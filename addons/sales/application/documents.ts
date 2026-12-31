/**
 * Teklif ve siparişin ortak başlık kuralları: müşteri ve varsayılanları, adres ve liste
 * denetimi, kur, kayıt kuralı "kendi kayıtları" ve DTO dönüşümleri.
 */
import { AuthorizationError, DomainError, Money, ValidationError, convertMoney, __ } from '@atlas/kernel'
import { localDate, ID, InputReader, matchesAny, type HandlerContext, type InputIssue, type TableFilter } from '@atlas/sdk'
import type { DocumentHeaderInput, DocumentTotalsDto, OrderLineDto, SalesLineDto } from '../contracts/index.ts'
import { chainDiscount, parsePercent, percentText, type DocumentTotals } from '../domain/sales.ts'
import { invoiceableQty, qtyText } from '../domain/fulfilment.ts'
import { LOCAL_CURRENCY, READ_ALL, type SalesDeps } from './deps.ts'
import type { CustomerRef } from './ports/catalog.ts'
import { ledUserIds, teamIdOf, type TeamTables } from './team-scope.ts'
import type { HeaderRow, LineRow, OrderLineRow } from './rows.ts'

export const DATE = /^\d{4}-\d{2}-\d{2}$/
export const today = (ctx: Pick<HandlerContext, 'now'>) => localDate(ctx.now())

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Başlık alanlarını okur (biçim denetimi); başvurular `resolveHeader` içinde denetlenir. */
export function readHeader(r: InputReader): DocumentHeaderInput {
  const date = (path: string) => r.text(path, { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const id = (path: string) => r.text(path, { pattern: ID })
  const value: Record<string, string> = {}
  const put = (key: string, v: string | undefined) => {
    if (v) value[key] = v
  }
  const customerId = r.text('customerId', { required: true, pattern: ID }) ?? ''
  put('contactPersonId', id('contactPersonId'))
  put('invoiceAddressId', id('invoiceAddressId'))
  put('deliveryAddressId', id('deliveryAddressId'))
  put('documentDate', date('documentDate'))
  put('currencyCode', r.text('currencyCode', { pattern: /^[A-Z]{3}$/ }))
  put('pricelistId', id('pricelistId'))
  put('paymentTermId', id('paymentTermId'))
  put('incoterm', r.text('incoterm', { pattern: /^[A-Z]{3}$/ }))
  put('salesRepUserId', id('salesRepUserId'))
  put('notesCustomer', r.text('notesCustomer', { max: 2000 }))
  put('notesInternal', r.text('notesInternal', { max: 2000 }))
  return { customerId, ...value }
}

export type ResolvedHeader = Omit<
  HeaderRow,
  | 'id'
  | 'company_id'
  | 'number'
  | 'subtotal'
  | 'discount_total'
  | 'tax_total'
  | 'withholding_total'
  | 'total'
  | 'total_local'
  | 'version'
  | 'created_at'
  | 'updated_at'
>

/**
 * Başlığı tamamlar ve denetler. Boş bırakılan para birimi, ödeme ve teslim koşulu, temsilci ve
 * adresler cari kartından gelir; kur belge tarihindeki kurdur (iş kuralı 11).
 */
export async function resolveHeader(
  deps: SalesDeps,
  ctx: Pick<HandlerContext, 'now'>,
  input: DocumentHeaderInput,
  customerTermsPricelistId: string | null,
  /** Yeni belgede temsilci seçilmediyse ve carinin temsilcisi yoksa belgeyi açan kişi: sahipsiz belge takip edilmez. */
  creatorId: string | null = null
): Promise<{ header: ResolvedHeader; customer: CustomerRef }> {
  const issues: InputIssue[] = []
  const customer = await deps.partners.get(input.customerId)
  if (!customer) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'customerId', message: __('cari bulunamadı') }])
  if (!customer.isActive) issues.push({ path: 'customerId', message: __('pasif cari seçilemez') })
  if (!customer.isCustomer) issues.push({ path: 'customerId', message: __('cari müşteri ya da potansiyel müşteri rolünde değil') })
  const date = input.documentDate ?? today(ctx)
  const currency = input.currencyCode ?? customer.currencyCode ?? LOCAL_CURRENCY
  if (!(await deps.refs.currencies()).includes(currency))
    issues.push({ path: 'currencyCode', message: __('para birimi tanımlı değil') })
  let rate = '1'
  if (currency !== LOCAL_CURRENCY) {
    const found = await deps.refs.rate(currency, date)
    if (found) rate = found
    else issues.push({ path: 'currencyCode', message: __('{date} için {currency} kuru yok; önce kuru girin', { date, currency }) })
  }
  const address = (id: string | undefined, type: string, path: string) => {
    if (id) {
      if (!customer.addresses.some((a) => a.id === id)) issues.push({ path, message: __('bu carinin adresi değil') })
      return id
    }
    const pick =
      customer.addresses.find((a) => a.type === type && a.isDefault) ??
      customer.addresses.find((a) => a.type === type) ??
      customer.addresses.find((a) => a.isDefault) ??
      customer.addresses[0]
    return pick?.id ?? null
  }
  if (input.contactPersonId && !customer.people.some((p) => p.id === input.contactPersonId))
    issues.push({ path: 'contactPersonId', message: __('bu carinin ilgili kişisi değil') })
  if (input.pricelistId && !(await deps.products.pricelists()).some((p) => p.id === input.pricelistId))
    issues.push({ path: 'pricelistId', message: __('etkin fiyat listesi bulunamadı') })
  const paymentTermId = input.paymentTermId ?? customer.paymentTermId
  if (input.paymentTermId && !(await deps.refs.paymentTerms()).some((t) => t.id === input.paymentTermId))
    issues.push({ path: 'paymentTermId', message: __('ödeme koşulu bulunamadı') })
  if (input.incoterm && !(await deps.refs.incoterms()).some((t) => t.code === input.incoterm))
    issues.push({ path: 'incoterm', message: __('teslim koşulu bulunamadı') })
  const salesRepUserId = input.salesRepUserId ?? customer.salesRepUserId ?? creatorId
  if (input.salesRepUserId && !(await deps.refs.users()).some((u) => u.id === input.salesRepUserId))
    issues.push({ path: 'salesRepUserId', message: __('kullanıcı bulunamadı') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return {
    customer,
    header: {
      customer_id: customer.id,
      contact_person_id:
        input.contactPersonId ?? customer.people.find((p) => p.isPrimary)?.id ?? customer.people[0]?.id ?? null,
      invoice_address_id: address(input.invoiceAddressId, 'invoice', 'invoiceAddressId'),
      delivery_address_id: address(input.deliveryAddressId, 'delivery', 'deliveryAddressId'),
      document_date: date,
      currency_code: currency,
      rate,
      pricelist_id: input.pricelistId ?? customerTermsPricelistId ?? null,
      payment_term_id: paymentTermId,
      incoterm: input.incoterm ?? customer.incoterm,
      sales_rep_user_id: salesRepUserId,
      team_id: await teamIdOf(deps.t, salesRepUserId),
      notes_customer: input.notesCustomer ?? '',
      notes_internal: input.notesInternal ?? '',
    },
  }
}

/** Belge toplamları ve yerel para karşılığı. */
export function totalsPatch(totals: DocumentTotals, currency: string, rate: string) {
  const local = currency === LOCAL_CURRENCY ? totals.total : convertMoney(totals.total, rate, LOCAL_CURRENCY)
  return {
    subtotal: totals.subtotal.toDecimalString(),
    discount_total: totals.discount.toDecimalString(),
    tax_total: totals.tax.toDecimalString(),
    withholding_total: totals.withheld.toDecimalString(),
    total: totals.total.toDecimalString(),
    total_local: local.toDecimalString(),
  }
}

export const toTotals = (h: HeaderRow): DocumentTotalsDto => ({
  subtotal: h.subtotal,
  discount: h.discount_total,
  tax: h.tax_total,
  withholding: h.withholding_total,
  total: h.total,
  totalLocal: h.total_local,
})

type ScopeCtx = Pick<HandlerContext, 'principal' | 'can'>

/**
 * Kayıt kuralı "kendi kayıtları" (kabul 8): `sales.order.read-all` izni olmayan kullanıcı
 * yalnızca temsilcisi olduğu, ekibindekilerin (liderse) ve temsilcisi atanmamış teklif ve siparişleri görür.
 */
/** Kayıt kuralının baktığı tek alan: belgenin satış temsilcisi. */
type Owned = { readonly sales_rep_user_id: string | null }

export async function documentRule(ctx: ScopeCtx, t: TeamTables): Promise<Array<TableFilter<Owned>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  if (!me) return [{ sales_rep_user_id: null }]
  // Ekip lideri ekibindekilerin belgelerini de görür.
  return [{ sales_rep_user_id: null }, { sales_rep_user_id: { in: [me, ...(await ledUserIds(t, me))] } }]
}
/** Aynı kural, okunmuş belgede */
export async function documentScope(ctx: ScopeCtx, t: TeamTables): Promise<(row: Owned) => boolean> {
  const rule = await documentRule(ctx, t)
  return (row) => matchesAny<Owned>(rule, row)
}

export async function assertVisible<R extends Owned>(ctx: ScopeCtx, t: TeamTables, row: R, what: string): Promise<R> {
  if (!(await documentScope(ctx, t))(row))
    throw new AuthorizationError(__('Bu {what} başka bir satış temsilcisine ait; görme yetkiniz yok.', { what }))
  return row
}

export function assertStatus(allowed: readonly string[], status: string, message: string): void {
  if (!allowed.includes(status)) throw new DomainError(message)
}

export function toLineDto(l: LineRow, variantCodes: ReadonlyMap<string, string>): SalesLineDto {
  const discounts = [l.discount1, l.discount2, l.discount3] as const
  const ratios = discounts.map((d) => parsePercent(d)).filter((d) => d !== undefined)
  return {
    id: l.id,
    sequence: l.sequence,
    type: l.type,
    variantId: l.variant_id,
    variantCode: l.variant_id ? (variantCodes.get(l.variant_id) ?? '') : '',
    description: l.description,
    qty: l.qty,
    uomCode: l.uom_code,
    listPrice: l.list_price,
    unitPrice: l.unit_price,
    priceIncludesTax: l.price_includes_tax === 1,
    discounts,
    discountPercent: percentText(chainDiscount(ratios)),
    taxRate: l.tax_rate,
    exemptionCode: l.exemption_code,
    withholdingCode: l.withholding_code,
    gross: l.line_gross,
    discount: l.line_discount,
    subtotal: l.line_subtotal,
    tax: l.line_tax,
    withholding: l.line_withholding,
    total: l.line_total,
    isOptional: l.is_optional === 1,
    agreementCodes: l.agreement_codes ? l.agreement_codes.split(',') : [],
  }
}

export const toOrderLineDto = (
  l: OrderLineRow,
  codes: ReadonlyMap<string, string>,
  policy: 'ordered' | 'delivered'
): OrderLineDto => ({
  ...toLineDto(l, codes),
  qtyDelivered: l.qty_delivered,
  qtyInvoiced: l.qty_invoiced,
  qtyReturned: l.qty_returned,
  qtyToInvoice:
    l.type === 'product' && !l.is_optional
      ? qtyText(
          invoiceableQty(
            { qty: l.qty, qtyDelivered: l.qty_delivered, qtyInvoiced: l.qty_invoiced, qtyWaived: l.qty_waived },
            policy
          )
        )
      : '0',
})

export async function variantCodes(deps: SalesDeps): Promise<Map<string, string>> {
  return new Map((await deps.products.variants()).map((v) => [v.id, v.code]))
}

/** Müşteri adları (liste ekranları için tek sorgu). */
export async function customerNames(deps: SalesDeps, ids?: readonly string[]): Promise<Map<string, { code: string; name: string }>> {
  return new Map((await deps.partners.customers(ids ? { ids } : undefined)).map((c) => [c.id, { code: c.code, name: c.name }]))
}
/** Liste süzgeci: adı ya da kodu metinle başlayan müşterilerin belgeleri */
export const customerSearch = (deps: SalesDeps) => {
  const by = (key: 'name' | 'code') => async ({ term }: { readonly term: string }) => [
    { customer_id: { in: (await deps.partners.customers({ [key]: term })).map((c) => c.id) } },
  ]
  return { customer: by('name'), customerCode: by('code') }
}

export const zeroMoney = (currency: string) => Money.zero(currency)
