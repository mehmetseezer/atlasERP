/**
 * Fatura satırı hesabı (Modül Kitapçığı finance, `finance_invoice_lines` ve iş kuralları 2, 3):
 * ürün varsayılanları (birim, vergi, belirlenmiş alıcı tevkifatı), girdi denetimi, vergi dökümü ve
 * tutarlar. Satırlar her kayıtta baştan hesaplanır.
 */
import { Money, NotFoundError, ValidationError, convertMoney, __, decimalText } from '@atlas/kernel'
import { ID, InputReader, type InputIssue } from '@atlas/sdk'
import type { AccountRoleDto, InvoiceLineInput, InvoiceLineSourceDto } from '../contracts/index.ts'
import {
  TYPE_INFO,
  computeInvoice,
  isReturn,
  normalizeQty,
  parsePercent,
  rateText,
  type InvoiceComputation,
  type InvoiceLineInput as DomainLine,
  type InvoiceType,
  type LineTax,
} from '../domain/invoice.ts'
import { LOCAL_CURRENCY, type FinanceDeps } from './deps.ts'
import type { PartnerRef, ResolvedTax } from './ports/catalog.ts'
import type { InvoiceLineRow, InvoiceRow, InvoiceTaxRow } from './rows.ts'

export const QTY = /^\d{1,12}(?:[.,]\d{1,3})?$/
export const PRICE = /^\d{1,15}(?:[.,]\d{1,4})?$/
export const MAX_LINES = 500
const ROLES = new Set<AccountRoleDto>(['goods', 'service', 'expense', 'asset', 'landed', 'service_cost'])
const dot = (s: string) => s.replace(',', '.')
/** "12.5" → "12.5000" (ölçek 4, kesme yok: girdi en çok 4 ondalık). */
const priceText = (t: string) => {
  const [i = '0', f = ''] = t.split('.')
  return `${BigInt(i)}.${f.padEnd(4, '0')}`
}
/** Ürünsüz satırın varsayılan birimi: UN/ECE C62 (adet). */
const DEFAULT_UOM = 'C62'

function readSource(l: InputReader, raw: unknown): InvoiceLineSourceDto | undefined {
  if (raw === undefined || raw === null) return undefined
  const s = l.nested('source')
  const out = {
    module: s.text('module', { required: true, pattern: /^[a-z][a-z0-9-]{1,40}$/ }) ?? '',
    type: s.text('type', { required: true, pattern: /^[a-z][a-z0-9.-]{1,60}$/ }) ?? '',
    id: s.text('id', { required: true, pattern: ID }) ?? '',
    lineId: s.text('lineId', { required: true, pattern: ID }) ?? '',
  }
  l.absorb('source', s)
  return out
}

/** Satır girdilerini okur; hatalar `lines.<sıra>.<alan>` yolunda toplanır. */
export function readLines(r: InputReader, raw: unknown): InvoiceLineInput[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('liste olmalı') })
    return []
  }
  if (raw.length > MAX_LINES) r.issues.push({ path: 'lines', message: __('en çok {MAX_LINES} satır olabilir', { MAX_LINES }) })
  return raw.slice(0, MAX_LINES).map((item, i) => {
    const l = new InputReader(item)
    const out: Record<string, unknown> = {
      qty: dot(
        l.text('qty', { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') }) ?? ''
      ),
      unitPrice: dot(
        l.text('unitPrice', { required: true, pattern: PRICE, patternMessage: __('en çok 4 ondalıklı sayı') }) ?? ''
      ),
    }
    const put = (k: string, v: string | undefined) => {
      if (v) out[k] = v
    }
    put('variantId', l.text('variantId', { pattern: ID }))
    put('description', l.text('description', { max: 500 }))
    put('uomCode', l.text('uomCode', { pattern: /^[A-Z0-9]{1,3}$/ }))
    put('discount', l.text('discount', { max: 6 }))
    put('withholdingCode', l.text('withholdingCode', { pattern: /^\d{3}$/ }))
    put('exemptionCode', l.text('exemptionCode', { pattern: /^\d{3}$/ }))
    const role = l.text('accountRole')
    if (role && !ROLES.has(role as AccountRoleDto)) l.issues.push({ path: 'accountRole', message: __('geçersiz') })
    else put('accountRole', role)
    const rawTaxes = (item as { taxIds?: unknown } | null)?.taxIds
    if (rawTaxes !== undefined) out.taxIds = l.list('taxIds', { pattern: ID, max: 5 })
    const source = readSource(l, (item as { source?: unknown } | null)?.source)
    if (source) out.source = source
    r.absorb(`lines.${i}`, l)
    return out as unknown as InvoiceLineInput
  })
}

export type BuiltLineRow = Omit<InvoiceLineRow, 'id' | 'company_id' | 'invoice_id'>
export type BuiltTaxRow = Omit<InvoiceTaxRow, 'id' | 'company_id' | 'invoice_id'>

export interface BuiltLines {
  readonly lines: readonly BuiltLineRow[]
  readonly taxes: readonly BuiltTaxRow[]
  readonly computation: InvoiceComputation
  readonly issues: readonly InputIssue[]
}

/** "1/5" → "%20", "29/200" → "%14,5" */
function percentLabel(r: { numerator: number; denominator: number }): string {
  const v = Math.round((r.numerator / r.denominator) * 10000) / 100
  return `%${decimalText(String(v))}`
}

/** İade satırı, asıl satıra bağlanır; girdi sözleşmesinde yer almaz (return-lines.ts kurar). */
export type BuildLineInput = InvoiceLineInput & { readonly returnOfLineId?: string }

export interface LineContext {
  readonly type: InvoiceType
  readonly currency: string
  /** Belge kuru: 1 birimin TL karşılığı */
  readonly rate: string
  readonly date: string
  readonly partner: PartnerRef
  /** Satırlar asıl faturadan kopyalandı: ürün tanımına bakılmaz (ürün artık satılmıyor olabilir) */
  readonly copied?: boolean
}

/** Aynı tevkifat kodundaki satırların KDV dahil toplamı sınırı aşmayan kodlar. */
function codesBelowLimit(
  lines: ReadonlyArray<{ readonly code: string; readonly gross: Money }>,
  rate: string,
  limit: string
): Set<string> {
  const max = Money.parse(limit, LOCAL_CURRENCY)
  const below = new Set<string>()
  for (const [code, group] of Map.groupBy(lines, (l) => l.code)) {
    const total = group.map((l) => l.gross).reduce((a, b) => a.add(b))
    const local = total.currency === LOCAL_CURRENCY ? total : convertMoney(total, rate, LOCAL_CURRENCY)
    if (local.compare(max) <= 0) below.add(code)
  }
  return below
}
const isPartial = (r: { numerator: number; denominator: number }) => r.numerator < r.denominator

/**
 * Taslakta elle seçilmiş, sınırı aşmayan tevkifat kodları (uyarı). Kaynağı olan satırın kodu
 * siparişin tamamına göre belirlendiğinden sayılmaz.
 */
export async function withholdingBelowLimit(
  deps: FinanceDeps,
  invoice: Pick<InvoiceRow, 'type' | 'currency_code' | 'rate' | 'invoice_date'>,
  lines: readonly InvoiceLineRow[]
): Promise<{ codes: string[]; limit: string } | null> {
  const coded = lines.filter((l) => l.withholding_code)
  if (!coded.length || isReturn(invoice.type)) return null
  const [limit, types] = await Promise.all([deps.refs.withholdingLimit(invoice.invoice_date), deps.refs.withholdings()])
  if (!limit) return null
  const partial = new Set(types.filter((w) => isPartial(w.rate)).map((w) => w.code))
  const money = (text: string) => Money.parse(text, invoice.currency_code)
  const below = codesBelowLimit(
    coded.map((l) => ({ code: l.withholding_code, gross: money(l.net_amount).add(money(l.tax_amount)) })),
    invoice.rate,
    limit
  )
  const codes = new Set(
    coded
      .filter((l) => !l.source_type && partial.has(l.withholding_code) && below.has(l.withholding_code))
      .map((l) => l.withholding_code)
  )
  return codes.size ? { codes: [...codes].sort(), limit } : null
}

/**
 * Satırları tamamlar, denetler ve hesaplar. Ürün seçiliyse boş birim ve vergiler ürünün satış/alış
 * tanımından gelir; belirlenmiş alıcıya satışta ürünün vergi grubundaki tevkifat kodu uygulanır. Bu
 * kendiliğinden gelen kod, tutar kısmi tevkifatın alt sınırını aşmıyorsa düşer (iş kuralı 3).
 */
export async function buildLines(
  deps: FinanceDeps,
  ctx: LineContext,
  inputs: readonly BuildLineInput[]
): Promise<BuiltLines> {
  const issues: InputIssue[] = []
  const info = TYPE_INFO[ctx.type]
  const productInstalled = deps.modules.has('product')
  const [withholdings, exemptions, units] = await Promise.all([
    deps.refs.withholdings(),
    deps.refs.exemptions(),
    productInstalled ? deps.products.units() : Promise.resolve([]),
  ])
  const wByCode = new Map(withholdings.map((w) => [w.code, w]))
  const exemptCodes = new Set(exemptions.map((e) => e.code))
  const unitCodes = new Set(units.map((u) => u.code))
  const variants = productInstalled ? new Map((await deps.products.variants()).map((v) => [v.id, v])) : new Map()
  /** Tevkifat kodu kullanıcıdan ya da kaynaktan değil, alıcı tanımından gelen satırlar */
  const automatic = new Set<number>()
  const domain: DomainLine[] = []
  const rows: Array<Omit<BuiltLineRow, 'discount_amount' | 'net_amount' | 'tax_amount' | 'withheld_amount'>> = []
  for (const [i, input] of inputs.entries()) {
    const at = (field: string, message: string) => issues.push({ path: `lines.${i}.${field}`, message })
    let uom = input.uomCode ?? ''
    let taxIds = input.taxIds
    let withholdingCode = input.withholdingCode ?? ''
    let description = input.description ?? ''
    if (input.variantId && !ctx.copied) {
      const variant = variants.get(input.variantId)
      if (!productInstalled) at('variantId', __('ürün modülü kurulu değil'))
      else if (!variant) at('variantId', __('ürün bulunamadı'))
      else {
        description ||= variant.name
        try {
          if (info.taxScope === 'sale') {
            const s = await deps.products.sellable(input.variantId, ctx.date)
            uom ||= s.uomCode
            taxIds ??= s.taxIds
            if (!input.withholdingCode && ctx.partner.isDesignatedBuyer && ctx.type === 'sale' && s.withholdingCode) {
              withholdingCode = s.withholdingCode
              automatic.add(i)
            }
          } else {
            const p = await deps.products.purchasable(input.variantId)
            uom ||= p.uomCode
            taxIds ??= p.taxIds
          }
        } catch (error) {
          if (!(error instanceof NotFoundError || error instanceof ValidationError)) throw error
          at('variantId', error.message)
        }
      }
    } else if (!input.variantId && !description) at('description', __('ürün seçilmediyse açıklama zorunlu'))
    uom ||= DEFAULT_UOM
    if (!ctx.copied && productInstalled && unitCodes.size && !unitCodes.has(uom)) at('uomCode', __('birim tanımlı değil'))
    const discount = parsePercent(input.discount ?? '')
    if (!discount) at('discount', __('0 ile 100 arasında, en çok 2 ondalıklı yüzde'))
    if (input.accountRole === 'landed' && info.taxScope !== 'purchase') at('accountRole', __('mal maliyetine dağıtılacak masraf yalnızca alış belgesinde olur'))
    if (input.accountRole === 'service_cost' && info.taxScope !== 'purchase') at('accountRole', __('hizmet üretim maliyeti yalnızca alış belgesinde olur'))
    if (Number(input.qty) <= 0) at('qty', __('sıfırdan büyük olmalı'))
    const w = withholdingCode ? wByCode.get(withholdingCode) : undefined
    if (withholdingCode && !w) at('withholdingCode', __('tevkifat kodu tanımlı değil'))
    if (input.exemptionCode && !exemptCodes.has(input.exemptionCode)) at('exemptionCode', __('istisna kodu tanımlı değil'))
    let taxes: ResolvedTax[] = []
    try {
      taxes = await deps.refs.taxes([...new Set(taxIds ?? [])], ctx.date, info.taxScope)
    } catch (error) {
      if (!(error instanceof NotFoundError || error instanceof ValidationError)) throw error
      at('taxIds', error.message)
    }
    // Vergiden muaf satıcı KDV hesaplamaz: üründen gelen KDV düşer, elle seçilen reddedilir.
    if (ctx.type === 'expense_slip') {
      if (input.taxIds && taxes.some((t) => t.type === 'vat' && t.rate.numerator > 0))
        at('taxIds', __('gider pusulasında KDV hesaplanmaz'))
      taxes = taxes.filter((t) => t.type !== 'vat')
    }
    if (w && !taxes.some((t) => t.type === 'vat')) at('withholdingCode', __('tevkifat yalnızca KDV’li satırda uygulanır'))
    const lineTaxes: LineTax[] = taxes.map((t) => ({ taxId: t.id, type: t.type, gibCode: t.gibCode, rate: t.rate }))
    domain.push({
      qty: normalizeQty(input.qty || '0'),
      unitPrice: input.unitPrice || '0',
      discount: discount ?? { numerator: 0, denominator: 1 },
      taxes: lineTaxes,
      withholding: w ? { code: w.code, rate: w.rate } : undefined,
      exemptionCode: input.exemptionCode,
    })
    rows.push({
      sequence: i + 1,
      variant_id: input.variantId ?? null,
      description,
      qty: normalizeQty(input.qty || '0'),
      uom_code: uom,
      unit_price: priceText(input.unitPrice || '0'),
      discount_rate: rateText(discount ?? { numerator: 0, denominator: 1 }),
      tax_ids: JSON.stringify(taxes.map((t) => t.id)),
      tax_text: taxes
        .map((t) => (t.type === 'vat' ? `KDV ${percentLabel(t.rate)}` : `${t.name} ${percentLabel(t.rate)}`))
        .join(', '),
      withholding_code: w ? w.code : '',
      exemption_code: input.exemptionCode ?? '',
      cost_center_id: null,
      analytic_tags: '[]',
      account_role: input.accountRole ?? (input.variantId ? 'goods' : 'service'),
      source_module: input.source?.module ?? '',
      source_type: input.source?.type ?? '',
      source_id: input.source?.id ?? '',
      source_line_id: input.source?.lineId ?? '',
      return_of_line_id: input.returnOfLineId ?? null,
    })
  }
  let computation = computeInvoice(issues.length ? [] : domain, ctx.currency)
  const limit = automatic.size && !issues.length ? await deps.refs.withholdingLimit(ctx.date) : undefined
  if (limit) {
    const below = codesBelowLimit(
      domain.flatMap((l, i) => {
        const a = computation.lines[i]!
        return l.withholding && isPartial(l.withholding.rate)
          ? [{ code: l.withholding.code, gross: a.net.add(a.tax) }]
          : []
      }),
      ctx.rate,
      limit
    )
    for (const i of automatic) {
      if (!below.has(rows[i]!.withholding_code)) continue
      domain[i] = { ...domain[i]!, withholding: undefined }
      rows[i] = { ...rows[i]!, withholding_code: '' }
    }
    if (below.size) computation = computeInvoice(domain, ctx.currency)
  }
  return {
    issues,
    computation,
    lines: issues.length
      ? []
      : rows.map((row, i) => {
          const a = computation.lines[i]!
          return {
            ...row,
            discount_amount: a.discount.toDecimalString(),
            net_amount: a.net.toDecimalString(),
            tax_amount: a.tax.toDecimalString(),
            withheld_amount: a.withheld.toDecimalString(),
          }
        }),
    taxes: computation.taxes.map((g) => ({
      tax_id: g.taxId,
      tax_type: g.type,
      tax_code: g.gibCode,
      base_amount: g.base.toDecimalString(),
      rate: rateText(g.rate),
      amount: g.amount.toDecimalString(),
      withholding_code: g.withholdingCode,
      withheld_amount: g.withheld.toDecimalString(),
      exemption_code: g.exemptionCode,
    })),
  }
}

/** Kayıtlı satırı yeniden hesaplama girdisine çevirir. */
export function lineInput(l: InvoiceLineRow): BuildLineInput {
  const [n, d] = l.discount_rate.split('/').map(Number)
  const discount = d ? String(Math.round(((n ?? 0) / d) * 10000) / 100) : '0'
  return {
    ...(l.variant_id ? { variantId: l.variant_id } : {}),
    description: l.description,
    qty: l.qty,
    uomCode: l.uom_code,
    unitPrice: l.unit_price,
    discount,
    taxIds: JSON.parse(l.tax_ids) as string[],
    ...(l.withholding_code ? { withholdingCode: l.withholding_code } : {}),
    ...(l.exemption_code ? { exemptionCode: l.exemption_code } : {}),
    accountRole: l.account_role,
    ...(l.return_of_line_id ? { returnOfLineId: l.return_of_line_id } : {}),
    ...(l.source_type
      ? { source: { module: l.source_module, type: l.source_type, id: l.source_id, lineId: l.source_line_id } }
      : {}),
  }
}
