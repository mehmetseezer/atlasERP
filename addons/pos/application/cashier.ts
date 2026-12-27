/**
 * Kasiyer yetkileri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateCashier,
  DeleteCashier,
  GetCashier,
  ListCashiers,
  PageCashiers,
  UpdateCashier,
  type CashierRole,
  type CashierDto,
  type CashierInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type CashierRow = {
  id: string
  company_id: string
  store_id: string
  user_id: string
  role: string
  discount_limit: string | null
  has_pin: number
  /** Kullanıcının kayıt anındaki adı */
  user_name: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'pos.cashier.read' } as const
const CREATE = { permission: 'pos.cashier.create' } as const
const UPDATE = { permission: 'pos.cashier.update' } as const
const DELETE = { permission: 'pos.cashier.delete' } as const
const RESOURCE = 'pos.cashier'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toCashier(r: CashierRow): CashierDto {
  return {
    id: r.id,
    storeId: r.store_id,
    userId: r.user_id,
    role: r.role as CashierRole,
    discountLimit: r.discount_limit,
    hasPin: r.has_pin === 1,
    userName: r.user_name,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCashierInput(r: InputReader): CashierInput {
  const storeId = r.text('storeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const userId = r.text('userId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const role = r.text('role', { required: true, pattern: /^(cashier|manager)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const discountLimit = r.text('discountLimit', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('discountLimit', discountLimit, { min: '0', max: '100' })
  return {
    storeId: storeId as string,
    userId: userId as string,
    role: role as CashierRole,
    ...(discountLimit !== undefined ? { discountLimit } : {}),
  }
}

const columnsOf = (input: CashierInput) => ({
    store_id: input.storeId,
    user_id: input.userId,
    role: input.role,
    discount_limit: input.discountLimit ?? null,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/cashier-refs.ts). */
export interface CashierRefs {
  storeId(id: string): Promise<unknown>
  userId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: CashierRefs, input: CashierInput, before?: CashierRow) {
  const links = [
    { path: 'storeId', value: input.storeId, old: before?.store_id, find: refs.storeId },
    { path: 'userId', value: input.userId, old: before?.user_id, find: refs.userId },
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

export function cashierQueryHandlers(table: ScopedTable<CashierRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CashierDto[]> = {
    query: ListCashiers,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toCashier)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<CashierDto>> = {
    query: PageCashiers,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { storeId: 'store_id', userId: 'user_id' }
      )
      return { ...found, rows: found.rows.map(toCashier) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CashierDto> = {
    query: GetCashier,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kasiyer yetkisi bulunamadı.'))
      return toCashier(row)
    },
  }
  return [list, page, get]
}

export function cashierCommandHandlers(table: ScopedTable<CashierRow>, refs: CashierRefs, rules: RecordRules<CashierInput, CashierRow>) {
  const create: CommandHandlerRegistration<CashierInput, CashierDto> = {
    command: CreateCashier,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readCashierInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const own = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: CashierRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        user_name: '',
        has_pin: 0,
        version: 1,
        created_at: now,
        updated_at: now,
        ...own,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toCashier(row)
    },
  }

  const update: CommandHandlerRegistration<CashierInput & { id: string; version: number }, CashierDto> = {
    command: UpdateCashier,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCashierInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kasiyer yetkisi bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toCashier({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCashier,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kasiyer yetkisi bulunamadı.'))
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
