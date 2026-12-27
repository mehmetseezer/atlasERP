/**
 * Operatörler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateOperator,
  DeleteOperator,
  GetOperator,
  ListOperators,
  PageOperators,
  UpdateOperator,
  type OperatorDto,
  type OperatorInput,
} from '../contracts/index.ts'

export type OperatorRow = {
  id: string
  company_id: string
  code: string
  name: string
  badge: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'manufacturing.operator.read' } as const
const CREATE = { permission: 'manufacturing.operator.create' } as const
const UPDATE = { permission: 'manufacturing.operator.update' } as const
const DELETE = { permission: 'manufacturing.operator.delete' } as const
const RESOURCE = 'manufacturing.operator'
const CODE = /^[A-Z0-9_-]+$/

export function toOperator(r: OperatorRow): OperatorDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    badge: r.badge,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readOperatorInput(r: InputReader): OperatorInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const badge = r.text('badge', { max: 200 }) ?? ''
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    badge,
    active,
  }
}

const columnsOf = (input: OperatorInput) => ({
    code: input.code,
    name: input.name,
    badge: input.badge ?? '',
    active: input.active ? 1 : 0,
})

/** Sicil no şirket içinde, kart numarası etkin operatörler içinde benzersizdir. */
async function assertUnique(table: ScopedTable<OperatorRow>, input: OperatorInput, selfId?: string) {
  const clash = await table.findOne({ code: input.code })
  if (clash && clash.id !== selfId) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
  if (!input.badge || !input.active) return
  const holder = (await table.find({ badge: input.badge, active: 1 })).find((o) => o.id !== selfId)
  if (holder) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'badge', message: __('bu kart {name} operatöründe', { name: holder.name }) }])
}

export function operatorQueryHandlers(table: ScopedTable<OperatorRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, OperatorDto[]> = {
    query: ListOperators,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toOperator)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<OperatorDto>> = {
    query: PageOperators,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', badge: 'badge' }
      )
      return { ...found, rows: found.rows.map(toOperator) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, OperatorDto> = {
    query: GetOperator,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Operatör bulunamadı.'))
      return toOperator(row)
    },
  }
  return [list, page, get]
}

export function operatorCommandHandlers(table: ScopedTable<OperatorRow>) {
  const create: CommandHandlerRegistration<OperatorInput, OperatorDto> = {
    command: CreateOperator,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readOperatorInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input)
      const now = ctx.now().toISOString()
      const row: OperatorRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toOperator(row)
    },
  }

  const update: CommandHandlerRegistration<OperatorInput & { id: string; version: number }, OperatorDto> = {
    command: UpdateOperator,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readOperatorInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Operatör bulunamadı.'))
      await assertUnique(table, input, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toOperator({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteOperator,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Operatör bulunamadı.'))
      try {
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
