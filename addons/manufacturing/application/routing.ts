/**
 * Rotalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateRouting,
  DeleteRouting,
  GetRouting,
  ListRoutings,
  PageRoutings,
  UpdateRouting,
  type RoutingDto,
  type RoutingDetailDto,
  type RoutingDocumentInput,
  type RoutingInput,
} from '../contracts/index.ts'
import { routingProblems } from '../domain/routing.ts'
import {
  assertRoutingLineRefs,
  findRoutingLines,
  readRoutingLines,
  saveRoutingLines,
  type RoutingLineRefs,
  type RoutingLineRow,
} from './routing-line.ts'

export type RoutingRow = {
  id: string
  company_id: string
  code: string
  name: string
  active: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'manufacturing.routing.read' } as const
const CREATE = { permission: 'manufacturing.routing.create' } as const
const UPDATE = { permission: 'manufacturing.routing.update' } as const
const DELETE = { permission: 'manufacturing.routing.delete' } as const
const RESOURCE = 'manufacturing.routing'
const CODE = /^[A-Z0-9_-]+$/

export function toRouting(r: RoutingRow): RoutingDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    active: r.active === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readRoutingInput(r: InputReader): RoutingInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const active = r.bool('active') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    code,
    name,
    active,
    notes,
  }
}

const columnsOf = (input: RoutingInput) => ({
    code: input.code,
    name: input.name,
    active: input.active ? 1 : 0,
    notes: input.notes ?? '',
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<RoutingRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<RoutingLineRow>, row: RoutingRow): Promise<RoutingDetailDto> {
  return { ...toRouting(row), lines: await findRoutingLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/routing.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof routingProblems>[0]) {
  const problems = routingProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

export function routingQueryHandlers(table: ScopedTable<RoutingRow>, lines: ScopedTable<RoutingLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, RoutingDto[]> = {
    query: ListRoutings,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toRouting)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<RoutingDto>> = {
    query: PageRoutings,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name' }
      )
      return { ...found, rows: found.rows.map(toRouting) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, RoutingDetailDto> = {
    query: GetRouting,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Rota bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function routingCommandHandlers(table: ScopedTable<RoutingRow>, lines: ScopedTable<RoutingLineRow>, lineRefs: RoutingLineRefs) {
  const create: CommandHandlerRegistration<RoutingDocumentInput, RoutingDetailDto> = {
    command: CreateRouting,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readRoutingInput(r), lines: readRoutingLines(input, r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRoutingLineRefs(lineRefs, input.lines)
      assertComplete(input.lines)
      const now = ctx.now().toISOString()
      const row: RoutingRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveRoutingLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<RoutingDocumentInput & { id: string; version: number }, RoutingDetailDto> = {
    command: UpdateRouting,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readRoutingInput(r), lines: readRoutingLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Rota bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRoutingLineRefs(lineRefs, input.lines, await lines.find({ routing_id: before.id }))
      assertComplete(input.lines)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveRoutingLines(lines, ctx, before.id, input.lines)
      ctx.audit.resource(RESOURCE, before.id)
      return detail(lines, { ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteRouting,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Rota bulunamadı.'))
      try {
        await lines.delete({ routing_id: row.id })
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
