/**
 * Mağazalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateStore,
  DeleteStore,
  GetStore,
  ListStores,
  PageStores,
  UpdateStore,
  type StoreDto,
  type StoreInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type StoreRow = {
  id: string
  company_id: string
  code: string
  name: string
  warehouse_id: string
  pricelist_id: string
  customer_id: string
  manager_id: string | null
  technical_user_id: string | null
  address: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'pos.store.read' } as const
const CREATE = { permission: 'pos.store.create' } as const
const UPDATE = { permission: 'pos.store.update' } as const
const DELETE = { permission: 'pos.store.delete' } as const
const RESOURCE = 'pos.store'
const CODE = /^[A-Z0-9_-]+$/

export function toStore(r: StoreRow): StoreDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    warehouseId: r.warehouse_id,
    pricelistId: r.pricelist_id,
    customerId: r.customer_id,
    managerId: r.manager_id,
    technicalUserId: r.technical_user_id,
    address: r.address,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readStoreInput(r: InputReader): StoreInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const warehouseId = r.text('warehouseId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const pricelistId = r.text('pricelistId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const customerId = r.text('customerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const managerId = r.text('managerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const technicalUserId = r.text('technicalUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const address = r.text('address', { max: 2000 }) ?? ''
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    warehouseId: warehouseId as string,
    pricelistId: pricelistId as string,
    customerId: customerId as string,
    ...(managerId !== undefined ? { managerId } : {}),
    ...(technicalUserId !== undefined ? { technicalUserId } : {}),
    address,
    active,
  }
}

const columnsOf = (input: StoreInput) => ({
    code: input.code,
    name: input.name,
    warehouse_id: input.warehouseId,
    pricelist_id: input.pricelistId,
    customer_id: input.customerId,
    manager_id: input.managerId ?? null,
    technical_user_id: input.technicalUserId ?? null,
    address: input.address ?? '',
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<StoreRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/store-refs.ts). */
export interface StoreRefs {
  warehouseId(id: string): Promise<unknown>
  pricelistId(id: string): Promise<unknown>
  customerId(id: string): Promise<unknown>
  managerId(id: string): Promise<unknown>
  technicalUserId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: StoreRefs, input: StoreInput, before?: StoreRow) {
  const links = [
    { path: 'warehouseId', value: input.warehouseId, old: before?.warehouse_id, find: refs.warehouseId },
    { path: 'pricelistId', value: input.pricelistId, old: before?.pricelist_id, find: refs.pricelistId },
    { path: 'customerId', value: input.customerId, old: before?.customer_id, find: refs.customerId },
    { path: 'managerId', value: input.managerId, old: before?.manager_id, find: refs.managerId },
    { path: 'technicalUserId', value: input.technicalUserId, old: before?.technical_user_id, find: refs.technicalUserId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

export function storeQueryHandlers(table: ScopedTable<StoreRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, StoreDto[]> = {
    query: ListStores,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toStore)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<StoreDto>> = {
    query: PageStores,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', warehouseId: 'warehouse_id', pricelistId: 'pricelist_id', customerId: 'customer_id', managerId: 'manager_id' }
      )
      return { ...found, rows: found.rows.map(toStore) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, StoreDto> = {
    query: GetStore,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Mağaza bulunamadı.'))
      return toStore(row)
    },
  }
  return [list, page, get]
}

export function storeCommandHandlers(table: ScopedTable<StoreRow>, refs: StoreRefs, rules: RecordRules<StoreInput, StoreRow>) {
  const create: CommandHandlerRegistration<StoreInput, StoreDto> = {
    command: CreateStore,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readStoreInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const own = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: StoreRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
        ...own,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toStore(row)
    },
  }

  const update: CommandHandlerRegistration<StoreInput & { id: string; version: number }, StoreDto> = {
    command: UpdateStore,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readStoreInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Mağaza bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toStore({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteStore,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Mağaza bulunamadı.'))
      await rules.remove?.(row, ctx)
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
