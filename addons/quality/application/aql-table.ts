/**
 * AQL tabloları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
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
  CreateAqlTable,
  DeleteAqlTable,
  GetAqlTable,
  ListAqlTables,
  PageAqlTables,
  LoadStandardAqlTables,
  UpdateAqlTable,
  type AqlTableDto,
  type AqlTableDetailDto,
  type AqlTableDocumentInput,
  type AqlTableInput,
} from '../contracts/index.ts'
import { STANDARD_TABLES, aqlTableProblems } from '../domain/aql-table.ts'
import { findAqlTableLines, readAqlTableLines, saveAqlTableLines } from './aql-table-line.ts'
import type { AqlTableLineRow, AqlTableRow } from './rows.ts'

const READ = { permission: 'quality.aql-table.read' } as const
const CREATE = { permission: 'quality.aql-table.create' } as const
const UPDATE = { permission: 'quality.aql-table.update' } as const
const DELETE = { permission: 'quality.aql-table.delete' } as const
const RESOURCE = 'quality.aql-table'
const CODE = /^[A-Z0-9_-]+$/

export function toAqlTable(r: AqlTableRow): AqlTableDto {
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
export function readAqlTableInput(r: InputReader): AqlTableInput {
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

const columnsOf = (input: AqlTableInput) => ({
    code: input.code,
    name: input.name,
    notes: input.notes ?? '',
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<AqlTableRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<AqlTableLineRow>, row: AqlTableRow): Promise<AqlTableDetailDto> {
  return { ...toAqlTable(row), lines: await findAqlTableLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/aql-table.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof aqlTableProblems>[0]) {
  const problems = aqlTableProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

export function aqlTableQueryHandlers(table: ScopedTable<AqlTableRow>, lines: ScopedTable<AqlTableLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, AqlTableDto[]> = {
    query: ListAqlTables,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toAqlTable)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<AqlTableDto>> = {
    query: PageAqlTables,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name' }
      )
      return { ...found, rows: found.rows.map(toAqlTable) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AqlTableDetailDto> = {
    query: GetAqlTable,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('AQL tablosu bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function aqlTableCommandHandlers(table: ScopedTable<AqlTableRow>, lines: ScopedTable<AqlTableLineRow>) {
  const create: CommandHandlerRegistration<AqlTableDocumentInput, AqlTableDetailDto> = {
    command: CreateAqlTable,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readAqlTableInput(r), lines: readAqlTableLines(input, r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      assertComplete(input.lines)
      const now = ctx.now().toISOString()
      const row: AqlTableRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveAqlTableLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<AqlTableDocumentInput & { id: string; version: number }, AqlTableDetailDto> = {
    command: UpdateAqlTable,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readAqlTableInput(r), lines: readAqlTableLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('AQL tablosu bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      assertComplete(input.lines)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveAqlTableLines(lines, ctx, before.id, input.lines)
      ctx.audit.resource(RESOURCE, before.id)
      return detail(lines, { ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAqlTable,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('AQL tablosu bulunamadı.'))
      try {
        await lines.delete({ aql_table_id: row.id })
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

  const loadStandard: CommandHandlerRegistration<Record<string, never>, { added: number }> = {
    command: LoadStandardAqlTables,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const { code, name, rows } of STANDARD_TABLES) {
        if (await table.findOne({ code })) continue
        const lines = rows.map(([lotFrom, lotTo, sampleSize, acceptNumber]) => ({ lotFrom, ...(lotTo === null ? {} : { lotTo }), sampleSize, acceptNumber }))
        await create.handle({ code, name, notes: sourceText('ISO 2859-1 tek katlı normal muayene'), active: true, lines }, ctx)
        added++
      }
      return { added }
    },
  }

  return [create, update, remove, loadStandard]
}
