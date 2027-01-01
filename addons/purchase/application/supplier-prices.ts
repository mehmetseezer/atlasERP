/**
 * Tedarikçi fiyatı ve tedarikçi ürün kodu (Modül Kitapçığı 15.4, 15.8) ve varsayılan fiyat bulma
 * (iş kuralı 1: tedarikçi fiyatı → çerçeve sözleşme → son alış fiyatı).
 */
import { NotFoundError, UnitPrice, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateSupplierPrice,
  DeleteSupplierPrice,
  GetSupplierPrice,
  GetSupplierPriceRecord,
  ListSupplierPrices,
  UpdateSupplierPrice,
  type ResolvedSupplierPriceDto,
  type SupplierPriceDto,
  type SupplierPriceFilter,
  type SupplierPriceInput,
} from '../contracts/index.ts'
import { choosePrice, normalizeQty, pickSupplierPrice, qty } from '../domain/purchase.ts'
import { DATE, LOCAL_CURRENCY, O_READ, SP_MANAGE, SP_READ, SUPPLIER_PRICE_RESOURCE, type PurchaseDeps } from './deps.ts'
import type { SupplierPriceRow } from './rows.ts'

type Names = ReadonlyMap<string, { code: string; name: string }>

export function toSupplierPrice(r: SupplierPriceRow, suppliers: Names, variants: Names): SupplierPriceDto {
  const s = suppliers.get(r.supplier_id)
  const v = variants.get(r.variant_id)
  return {
    id: r.id,
    supplierId: r.supplier_id,
    supplierCode: s?.code ?? '',
    supplierName: s?.name ?? '',
    variantId: r.variant_id,
    variantCode: v?.code ?? '',
    variantName: v?.name ?? '',
    supplierProductCode: r.supplier_product_code,
    supplierProductName: r.supplier_product_name,
    minQty: r.min_qty,
    unitPrice: r.unit_price,
    currencyCode: r.currency_code,
    leadDays: r.lead_days,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    isPreferred: r.is_preferred === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export const supplierNames = async (deps: PurchaseDeps, ids?: readonly string[]): Promise<Names> =>
  new Map((await deps.partners.suppliers(ids ? { ids } : undefined)).map((s) => [s.id, s]))
/** Liste süzgeci: adı ya da kodu metinle başlayan tedarikçilerin belgeleri */
export const supplierSearch = (deps: PurchaseDeps) => {
  const by = (key: 'name' | 'code') => async ({ term }: { readonly term: string }) => [
    { supplier_id: { in: (await deps.partners.suppliers({ [key]: term })).map((s) => s.id) } },
  ]
  return { supplier: by('name'), supplierCode: by('code') }
}
/** Liste süzgeci: numarası metinle başlayan siparişin belgeleri */
export const orderSearch = (deps: PurchaseDeps) => async ({ term }: { readonly term: string }) => [
  { order_id: { in: (await deps.t.orders.select({ where: { number: { startsWith: term } } })).map((o) => o.id) } },
]
export const variantNames = async (deps: PurchaseDeps): Promise<Names> =>
  new Map((await deps.products.variants()).map((v) => [v.id, v]))

const QTY = /^\d{1,12}(?:[.,]\d{1,3})?$/
const PRICE = /^\d{1,15}(?:[.,]\d{1,4})?$/

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readSupplierPriceInput(r: InputReader): SupplierPriceInput {
  const supplierId = r.text('supplierId', { required: true, pattern: ID }) ?? ''
  const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
  const supplierProductCode = r.text('supplierProductCode', { max: 60 }) ?? ''
  const supplierProductName = r.text('supplierProductName', { max: 200 }) ?? ''
  const minQty = r.text('minQty', { pattern: QTY, patternMessage: __('en çok 3 ondalıklı sayı') })?.replace(',', '.')
  const unitPrice = r.text('unitPrice', { required: true, pattern: PRICE, patternMessage: __('en çok 4 ondalıklı sayı') })
  const currencyCode = r.text('currencyCode', { pattern: /^[A-Z]{3}$/ })
  const leadDays = r.int('leadDays', { min: 0, max: 3650 })
  const validFrom = r.text('validFrom', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const validTo = r.text('validTo', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  if (validFrom && validTo && validTo < validFrom)
    r.issues.push({ path: 'validTo', message: __('başlangıçtan önce olamaz') })
  return {
    supplierId,
    variantId,
    supplierProductCode,
    supplierProductName,
    ...(minQty ? { minQty } : {}),
    unitPrice: (unitPrice ?? '').replace(',', '.'),
    ...(currencyCode ? { currencyCode } : {}),
    ...(leadDays !== undefined ? { leadDays } : {}),
    ...(validFrom ? { validFrom } : {}),
    ...(validTo ? { validTo } : {}),
    isPreferred: r.bool('isPreferred') ?? false,
  }
}

async function columnsOf(deps: PurchaseDeps, input: SupplierPriceInput) {
  const issues: Array<{ path: string; message: string }> = []
  const supplier = await deps.partners.get(input.supplierId)
  if (!supplier) issues.push({ path: 'supplierId', message: __('cari bulunamadı') })
  else if (!supplier.isSupplier) issues.push({ path: 'supplierId', message: __('cari tedarikçi rolünde değil') })
  if (!(await deps.products.variants()).some((v) => v.id === input.variantId))
    issues.push({ path: 'variantId', message: __('ürün bulunamadı') })
  const currency = input.currencyCode ?? supplier?.currencyCode ?? LOCAL_CURRENCY
  if (!(await deps.refs.currencies()).includes(currency))
    issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return {
    supplier_id: input.supplierId,
    variant_id: input.variantId,
    supplier_product_code: input.supplierProductCode ?? '',
    supplier_product_name: input.supplierProductName ?? '',
    min_qty: normalizeQty(input.minQty ?? '0'),
    unit_price: UnitPrice.parse(input.unitPrice, currency).toDecimalString(),
    currency_code: currency,
    lead_days: input.leadDays ?? null,
    valid_from: input.validFrom ?? '',
    valid_to: input.validTo ?? '',
    is_preferred: input.isPreferred ? 1 : 0,
  }
}

export const priceCandidate = (r: SupplierPriceRow) => ({
  id: r.id,
  minQty: r.min_qty,
  unitPrice: r.unit_price,
  currencyCode: r.currency_code,
  validFrom: r.valid_from,
  validTo: r.valid_to,
  isPreferred: r.is_preferred === 1,
  leadDays: r.lead_days,
  supplierProductCode: r.supplier_product_code,
})

/**
 * Tedarikçinin belge tarihinde geçerli, aynı para birimindeki etkin çerçeve sözleşmesi (iş kuralı
 * 1 ve 7: süresi dolan sözleşmeden fiyat çekilmez). Birden çoksa en son başlayan.
 */
export async function activeAgreement(
  deps: PurchaseDeps,
  supplierId: string,
  currency: string,
  date: string
): Promise<{ id: string; number: string; prices: Map<string, string> } | undefined> {
  const found = (await deps.t.agreements.find({ supplier_id: supplierId, status: 'active', currency_code: currency }))
    .filter((a) => a.valid_from <= date && date <= a.valid_to)
    .sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0]
  if (!found) return undefined
  const lines = await deps.t.agreementLines.find({ agreement_id: found.id })
  return { id: found.id, number: found.number, prices: new Map(lines.map((l) => [l.variant_id, l.unit_price])) }
}

/**
 * İş kuralı 1: sözleşme varsa sözleşme fiyatı önceliklidir; sonra tedarikçi fiyatı, sonra son alış
 * fiyatı (aynı tedarikçinin aynı para birimindeki en son onaylı siparişindeki fiyat). `agreement`
 * verilmezse tedarikçinin etkin çerçeve sözleşmesine bakılır.
 */
export async function resolvePrice(
  deps: PurchaseDeps,
  at: { supplierId: string; variantId: string; qty: string; date: string; currency: string; excludeOrderId?: string },
  agreement?: string
): Promise<ResolvedSupplierPriceDto> {
  agreement ??= (await activeAgreement(deps, at.supplierId, at.currency, at.date))?.prices.get(at.variantId)
  const prices = await deps.t.supplierPrices.find({ supplier_id: at.supplierId, variant_id: at.variantId })
  const supplier = pickSupplierPrice(prices.map(priceCandidate), { qty: at.qty, date: at.date, currency: at.currency })
  let last: string | undefined
  if (!agreement && !supplier) {
    const lines = await deps.t.orderLines.find({ variant_id: at.variantId })
    const orders = new Map(
      (await deps.t.orders.find({ supplier_id: at.supplierId, currency_code: at.currency }))
        .filter((o) => (o.status === 'confirmed' || o.status === 'done') && o.id !== at.excludeOrderId)
        .map((o) => [o.id, o])
    )
    const latest = lines
      .filter((l) => orders.has(l.order_id))
      .sort((a, b) => {
        const oa = orders.get(a.order_id)!
        const ob = orders.get(b.order_id)!
        return ob.order_date.localeCompare(oa.order_date) || ob.confirmed_at.localeCompare(oa.confirmed_at)
      })[0]
    last = latest?.unit_price
  }
  const choice = choosePrice({ agreement, supplier: supplier?.unitPrice, last })
  return {
    found: !!choice,
    unitPrice: choice?.price ?? '',
    currencyCode: at.currency,
    source: choice?.source === 'manual' || !choice ? '' : choice.source,
    supplierProductCode:
      supplier?.supplierProductCode ?? prices.find((p) => p.supplier_product_code)?.supplier_product_code ?? '',
    leadDays: supplier?.leadDays ?? null,
  }
}

const idOnly = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function supplierPriceQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<SupplierPriceFilter, SupplierPriceDto[]> = {
    query: ListSupplierPrices,
    access: SP_READ,
    async handle(input) {
      const where = {
        ...(input?.supplierId ? { supplier_id: input.supplierId } : {}),
        ...(input?.variantId ? { variant_id: input.variantId } : {}),
      }
      const [rows, s, v] = await Promise.all([
        deps.t.supplierPrices.find(where),
        supplierNames(deps),
        variantNames(deps),
      ])
      return rows
        .map((r) => toSupplierPrice(r, s, v))
        .sort(
          (a, b) =>
            a.supplierName.localeCompare(b.supplierName, 'tr') ||
            a.variantCode.localeCompare(b.variantCode, 'tr') ||
            qty(a.minQty).compare(qty(b.minQty))
        )
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, SupplierPriceDto> = {
    query: GetSupplierPriceRecord,
    access: SP_READ,
    validate: idOnly,
    async handle(input) {
      const row = await deps.t.supplierPrices.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Tedarikçi fiyatı bulunamadı.'))
      return toSupplierPrice(row, await supplierNames(deps), await variantNames(deps))
    },
  }
  const resolve: QueryHandlerRegistration<
    { supplierId: string; variantId: string; qty: string; date: string; currencyCode?: string },
    ResolvedSupplierPriceDto
  > = {
    query: GetSupplierPrice,
    access: O_READ,
    validate(input) {
      const r = new InputReader(input)
      const supplierId = r.text('supplierId', { required: true, pattern: ID }) ?? ''
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const q = r.text('qty', { required: true, pattern: QTY }) ?? ''
      const date = r.text('date', { required: true, pattern: DATE }) ?? ''
      const currencyCode = r.text('currencyCode', { pattern: /^[A-Z]{3}$/ })
      r.done()
      return { supplierId, variantId, qty: q.replace(',', '.'), date, ...(currencyCode ? { currencyCode } : {}) }
    },
    async handle(input) {
      const supplier = await deps.partners.get(input.supplierId)
      const currency = input.currencyCode ?? supplier?.currencyCode ?? LOCAL_CURRENCY
      return resolvePrice(deps, { ...input, currency })
    },
  }
  return [list, get, resolve]
}

export function supplierPriceCommandHandlers(deps: PurchaseDeps) {
  const create: CommandHandlerRegistration<SupplierPriceInput, SupplierPriceDto> = {
    command: CreateSupplierPrice,
    access: SP_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const value = readSupplierPriceInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const row: SupplierPriceRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...(await columnsOf(deps, input)),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.supplierPrices.insert(row)
      ctx.audit.resource(SUPPLIER_PRICE_RESOURCE, row.id)
      return toSupplierPrice(row, await supplierNames(deps), await variantNames(deps))
    },
  }

  const update: CommandHandlerRegistration<SupplierPriceInput & { id: string; version: number }, SupplierPriceDto> = {
    command: UpdateSupplierPrice,
    access: SP_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readSupplierPriceInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.t.supplierPrices.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Tedarikçi fiyatı bulunamadı.'))
      const patch = { ...(await columnsOf(deps, input)), updated_at: ctx.now().toISOString() }
      const version = await deps.t.supplierPrices.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(SUPPLIER_PRICE_RESOURCE, before.id, {
        unit_price: { before: before.unit_price, after: patch.unit_price },
      })
      return toSupplierPrice({ ...before, ...patch, version }, await supplierNames(deps), await variantNames(deps))
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSupplierPrice,
    access: SP_MANAGE,
    validate: idOnly,
    async handle(input, ctx) {
      const row = await deps.t.supplierPrices.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Tedarikçi fiyatı bulunamadı.'))
      await deps.t.supplierPrices.delete({ id: row.id })
      ctx.audit.resource(SUPPLIER_PRICE_RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
