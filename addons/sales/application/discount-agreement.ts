/**
 * İskonto anlaşmaları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateDiscountAgreement,
  DeleteDiscountAgreement,
  GetDiscountAgreement,
  ListDiscountAgreements,
  PageDiscountAgreements,
  UpdateDiscountAgreement,
  type DiscountAgreementCustomerScope,
  type DiscountAgreementProductScope,
  type DiscountAgreementDto,
  type DiscountAgreementInput,
} from '../contracts/index.ts'
import { parsePercent } from '../domain/sales.ts'

export type DiscountAgreementRow = {
  id: string
  company_id: string
  code: string
  name: string
  customer_scope: string
  partner_group_id: string | null
  customer_id: string | null
  product_scope: string
  category_id: string | null
  variant_id: string | null
  percent: string
  min_qty: string | null
  min_amount: string | null
  valid_from: string | null
  valid_to: string | null
  stackable: number
  active: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'sales.discount-agreement.read' } as const
const CREATE = { permission: 'sales.discount-agreement.create' } as const
const UPDATE = { permission: 'sales.discount-agreement.update' } as const
const DELETE = { permission: 'sales.discount-agreement.delete' } as const
const RESOURCE = 'sales.discount-agreement'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toDiscountAgreement(r: DiscountAgreementRow): DiscountAgreementDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    customerScope: r.customer_scope as DiscountAgreementCustomerScope,
    partnerGroupId: r.partner_group_id,
    customerId: r.customer_id,
    productScope: r.product_scope as DiscountAgreementProductScope,
    categoryId: r.category_id,
    variantId: r.variant_id,
    percent: r.percent,
    minQty: r.min_qty,
    minAmount: r.min_amount,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    stackable: r.stackable === 1,
    active: r.active === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readDiscountAgreementInput(r: InputReader): DiscountAgreementInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const customerScope = r.text('customerScope', { required: true, pattern: /^(all|group|customer)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const partnerGroupId = r.text('partnerGroupId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const customerId = r.text('customerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const productScope = r.text('productScope', { required: true, pattern: /^(all|category|product)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const categoryId = r.text('categoryId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const variantId = r.text('variantId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const percent = r.text('percent', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('percent', percent, { min: '0', max: '100' })
  const minQty = r.text('minQty', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('minQty', minQty, { min: '0' })
  const minAmount = r.text('minAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('minAmount', minAmount, { min: '0' })
  const validFrom = r.text('validFrom', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const stackable = r.bool('stackable') ?? false
  const active = r.bool('active') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    partnerGroupId: ['group'].includes(customerScope ?? ''),
    customerId: ['customer'].includes(customerScope ?? ''),
    categoryId: ['category'].includes(productScope ?? ''),
    variantId: ['product'].includes(productScope ?? ''),
  }
  if (shown.partnerGroupId && !partnerGroupId) r.issues.push({ path: 'partnerGroupId', message: __('zorunlu') })
  if (shown.customerId && !customerId) r.issues.push({ path: 'customerId', message: __('zorunlu') })
  if (shown.categoryId && !categoryId) r.issues.push({ path: 'categoryId', message: __('zorunlu') })
  if (shown.variantId && !variantId) r.issues.push({ path: 'variantId', message: __('zorunlu') })
  if (percent !== undefined && (!parsePercent(percent) || Number(percent) <= 0))
    r.issues.push({ path: 'percent', message: __('sıfırdan büyük, en çok 2 ondalık') })
  if (validFrom && validTo && validTo < validFrom) r.issues.push({ path: 'validTo', message: __('başlangıçtan önce olamaz') })
  return {
    code,
    name,
    customerScope: customerScope as DiscountAgreementCustomerScope,
    ...(shown.partnerGroupId && partnerGroupId !== undefined ? { partnerGroupId } : {}),
    ...(shown.customerId && customerId !== undefined ? { customerId } : {}),
    productScope: productScope as DiscountAgreementProductScope,
    ...(shown.categoryId && categoryId !== undefined ? { categoryId } : {}),
    ...(shown.variantId && variantId !== undefined ? { variantId } : {}),
    percent: percent as string,
    ...(minQty !== undefined ? { minQty } : {}),
    ...(minAmount !== undefined ? { minAmount } : {}),
    ...(validFrom !== undefined ? { validFrom } : {}),
    ...(validTo !== undefined ? { validTo } : {}),
    stackable,
    active,
    notes,
  }
}

const columnsOf = (input: DiscountAgreementInput) => ({
    code: input.code,
    name: input.name,
    customer_scope: input.customerScope,
    partner_group_id: input.partnerGroupId ?? null,
    customer_id: input.customerId ?? null,
    product_scope: input.productScope,
    category_id: input.categoryId ?? null,
    variant_id: input.variantId ?? null,
    percent: input.percent,
    min_qty: input.minQty ?? null,
    min_amount: input.minAmount ?? null,
    valid_from: input.validFrom ?? null,
    valid_to: input.validTo ?? null,
    stackable: input.stackable ? 1 : 0,
    active: input.active ? 1 : 0,
    notes: input.notes ?? '',
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<DiscountAgreementRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/discount-agreement-refs.ts). */
export interface DiscountAgreementRefs {
  partnerGroupId(id: string): Promise<unknown>
  customerId(id: string): Promise<unknown>
  categoryId(id: string): Promise<unknown>
  variantId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: DiscountAgreementRefs, input: DiscountAgreementInput, before?: DiscountAgreementRow) {
  const links = [
    { path: 'partnerGroupId', value: input.partnerGroupId, old: before?.partner_group_id, find: refs.partnerGroupId },
    { path: 'customerId', value: input.customerId, old: before?.customer_id, find: refs.customerId },
    { path: 'categoryId', value: input.categoryId, old: before?.category_id, find: refs.categoryId },
    { path: 'variantId', value: input.variantId, old: before?.variant_id, find: refs.variantId },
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

export function discountAgreementQueryHandlers(table: ScopedTable<DiscountAgreementRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, DiscountAgreementDto[]> = {
    query: ListDiscountAgreements,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toDiscountAgreement)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<DiscountAgreementDto>> = {
    query: PageDiscountAgreements,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', partnerGroupId: 'partner_group_id', customerId: 'customer_id' }
      )
      return { ...found, rows: found.rows.map(toDiscountAgreement) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, DiscountAgreementDto> = {
    query: GetDiscountAgreement,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('İskonto anlaşması bulunamadı.'))
      return toDiscountAgreement(row)
    },
  }
  return [list, page, get]
}

export function discountAgreementCommandHandlers(table: ScopedTable<DiscountAgreementRow>, refs: DiscountAgreementRefs) {
  const create: CommandHandlerRegistration<DiscountAgreementInput, DiscountAgreementDto> = {
    command: CreateDiscountAgreement,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readDiscountAgreementInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: DiscountAgreementRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toDiscountAgreement(row)
    },
  }

  const update: CommandHandlerRegistration<DiscountAgreementInput & { id: string; version: number }, DiscountAgreementDto> = {
    command: UpdateDiscountAgreement,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readDiscountAgreementInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İskonto anlaşması bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toDiscountAgreement({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteDiscountAgreement,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('İskonto anlaşması bulunamadı.'))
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
