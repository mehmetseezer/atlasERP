/**
 * Kontrol listeleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateChecklist,
  DeleteChecklist,
  GetChecklist,
  ListChecklists,
  PageChecklists,
  UpdateChecklist,
  type ChecklistDto,
  type ChecklistDetailDto,
  type ChecklistDocumentInput,
  type ChecklistInput,
} from '../contracts/index.ts'
import { checklistProblems } from '../domain/checklist.ts'
import {
  findChecklistLines,
  readChecklistLines,
  saveChecklistLines,
  type ChecklistLineRow,
} from './checklist-line.ts'

export type ChecklistRow = {
  id: string
  company_id: string
  code: string
  name: string
  notes: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'maintenance.checklist.read' } as const
const CREATE = { permission: 'maintenance.checklist.create' } as const
const UPDATE = { permission: 'maintenance.checklist.update' } as const
const DELETE = { permission: 'maintenance.checklist.delete' } as const
const RESOURCE = 'maintenance.checklist'
const CODE = /^[A-Z0-9_-]+$/

export function toChecklist(r: ChecklistRow): ChecklistDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    notes: r.notes,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readChecklistInput(r: InputReader): ChecklistInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const notes = r.text('notes', { max: 2000 }) ?? ''
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    notes,
    active,
  }
}

const columnsOf = (input: ChecklistInput) => ({
    code: input.code,
    name: input.name,
    notes: input.notes ?? '',
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<ChecklistRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<ChecklistLineRow>, row: ChecklistRow): Promise<ChecklistDetailDto> {
  return { ...toChecklist(row), lines: await findChecklistLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/checklist.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof checklistProblems>[0]) {
  const problems = checklistProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

export function checklistQueryHandlers(table: ScopedTable<ChecklistRow>, lines: ScopedTable<ChecklistLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ChecklistDto[]> = {
    query: ListChecklists,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toChecklist)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ChecklistDto>> = {
    query: PageChecklists,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name' }
      )
      return { ...found, rows: found.rows.map(toChecklist) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ChecklistDetailDto> = {
    query: GetChecklist,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kontrol listesi bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function checklistCommandHandlers(table: ScopedTable<ChecklistRow>, lines: ScopedTable<ChecklistLineRow>) {
  const create: CommandHandlerRegistration<ChecklistDocumentInput, ChecklistDetailDto> = {
    command: CreateChecklist,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readChecklistInput(r), lines: readChecklistLines(input, r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      assertComplete(input.lines)
      const now = ctx.now().toISOString()
      const row: ChecklistRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveChecklistLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<ChecklistDocumentInput & { id: string; version: number }, ChecklistDetailDto> = {
    command: UpdateChecklist,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readChecklistInput(r), lines: readChecklistLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kontrol listesi bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      assertComplete(input.lines)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveChecklistLines(lines, ctx, before.id, input.lines)
      ctx.audit.resource(RESOURCE, before.id)
      return detail(lines, { ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteChecklist,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kontrol listesi bulunamadı.'))
      try {
        await lines.delete({ checklist_id: row.id })
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
