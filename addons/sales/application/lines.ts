/**
 * Satır hesabı (Modül Kitapçığı sales, iş kuralları 1, 2 ve 4): fiyat bulma, zincir iskonto,
 * vergi profili ve tutarlar. Teklif ve sipariş aynı kuralı kullanır; satırlar her kayıtta
 * baştan hesaplanır, belge toplamı satır toplamlarıdır.
 */
import { Money, UnitPrice, convertMoney, ratio, type Ratio, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type InputIssue } from '@atlas/sdk'
import type { SalesLineInput } from '../contracts/index.ts'
import { agreementApplies, pickAgreements } from '../domain/commercial.ts'
import {
  LINE_TYPES,
  computeSalesLine,
  convertUnitPrice,
  parsePercent,
  rateText,
  sumSalesLines,
  type DocumentTotals,
  type LineType,
  type SalesLineAmounts,
} from '../domain/sales.ts'
import { LOCAL_CURRENCY, OVERRIDE_PRICE, type SalesDeps } from './deps.ts'
import { toDiscountAgreement } from './discount-agreement.ts'
import type { CustomerRef } from './ports/catalog.ts'
import type { LineRow } from './rows.ts'

export const QTY = /^\d{1,12}(?:[.,]\d{1,3})?$/
export const PRICE = /^\d{1,15}(?:[.,]\d{1,4})?$/
export const MAX_LINES = 200
/** Yurt dışı müşteriye satışta KDV istisnası (GİB 301: mal ihracatı). */
export const EXPORT_EXEMPTION = '301'

const dot = (s: string) => s.replace(',', '.')

/** Satır girdilerini okur; hatalar `lines.<sıra>.<alan>` yolunda toplanır. */
export function readLines(r: InputReader, raw: unknown): SalesLineInput[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('liste olmalı') })
    return []
  }
  if (raw.length > MAX_LINES) r.issues.push({ path: 'lines', message: __('en çok {MAX_LINES} satır olabilir', { MAX_LINES }) })
  return raw.slice(0, MAX_LINES).map((item, i) => {
    const l = new InputReader(item)
    const type = (l.text('type') || 'product') as LineType
    if (!LINE_TYPES.includes(type)) l.issues.push({ path: 'type', message: __('geçersiz') })
    const line: SalesLineInput = {
      type,
      ...opt('variantId', l.text('variantId', { pattern: ID })),
      ...opt('description', l.text('description', { max: 500 })),
      ...opt('qty', l.text('qty', { pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') })),
      ...opt('uomCode', l.text('uomCode', { pattern: /^[A-Z0-9]{1,3}$/ })),
      ...opt('unitPrice', l.text('unitPrice', { pattern: PRICE, patternMessage: __('en çok 4 ondalıklı sayı') })),
      ...opt('discount1', l.text('discount1', { max: 6 })),
      ...opt('discount2', l.text('discount2', { max: 6 })),
      ...opt('discount3', l.text('discount3', { max: 6 })),
      ...(l.bool('isOptional') ? { isOptional: true } : {}),
    }
    r.absorb(`lines.${i}`, l)
    return line
  })
}

const opt = <K extends string>(key: K, value: string | undefined) =>
  (value ? { [key]: value } : {}) as Partial<Record<K, string>>

export interface LineContext {
  readonly customer: CustomerRef
  readonly currency: string
  readonly date: string
  /** Fiyat bulma sırası (iş kuralı 1): müşteri ticari ayarındaki liste, sonra belgedeki liste */
  readonly pricelistIds: readonly string[]
  readonly discountLevels: number
}

export interface BuiltLine {
  readonly row: Omit<LineRow, 'id' | 'company_id' | 'document_id'>
  readonly amounts: SalesLineAmounts | undefined
}

const addRate = (a: Ratio, b: Ratio): Ratio =>
  ratio(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator)

/**
 * Satırları hesaplar. Ürün satırı: satılabilirlik, birim, fiyat (girilmemişse listeden),
 * iskonto, KDV ve tevkifat; başlık ve not satırlarının tutarı yoktur.
 */
export async function buildLines(
  deps: SalesDeps,
  ctx: Pick<HandlerContext, 'can'>,
  lc: LineContext,
  inputs: readonly SalesLineInput[]
): Promise<{ lines: BuiltLine[]; totals: DocumentTotals; issues: InputIssue[] }> {
  const issues: InputIssue[] = []
  const lines: BuiltLine[] = []
  const canOverride = await ctx.can(OVERRIDE_PRICE)
  const variants = new Map((await deps.products.variants()).map((v) => [v.id, v]))
  const agreements = (await deps.t.discountAgreements.find({ active: 1 })).map(toDiscountAgreement)
  const foreign = lc.customer.countryCode !== 'TR'
  // Listenin para birimi belgeninkinden farklıysa fiyat belge tarihindeki kurla çevrilir.
  const rateOf = async (currency: string) =>
    currency === LOCAL_CURRENCY ? '1' : await deps.refs.rate(currency, lc.date)
  const inDocumentCurrency = async (price: string, currency: string) => {
    if (!currency || currency === lc.currency) return price
    const [from, to] = [await rateOf(currency), await rateOf(lc.currency)]
    return from && to ? convertUnitPrice(price, from, to) : undefined
  }
  for (const [i, input] of inputs.entries()) {
    const at = (field: string, message: string) => issues.push({ path: `lines.${i}.${field}`, message })
    const type = input.type ?? 'product'
    const base = {
      sequence: (i + 1) * 10,
      type,
      variant_id: null,
      description: input.description ?? '',
      qty: '0',
      uom_code: null,
      list_price: null,
      unit_price: '0',
      price_includes_tax: 0,
      discount1: '0',
      discount2: '0',
      discount3: '0',
      tax_ids: '',
      tax_rate: '0/1',
      exemption_code: '',
      withholding_code: '',
      withholding_rate: '0/1',
      line_gross: '0',
      line_discount: '0',
      line_subtotal: '0',
      line_tax: '0',
      line_withholding: '0',
      line_total: '0',
      is_optional: 0,
      agreement_codes: '',
    } satisfies BuiltLine['row']
    if (type !== 'product') {
      if (!input.description) at('description', 'zorunlu')
      lines.push({ row: base, amounts: undefined })
      continue
    }
    const variant = input.variantId ? variants.get(input.variantId) : undefined
    if (!input.variantId) at('variantId', 'zorunlu')
    else if (!variant) at('variantId', __('ürün bulunamadı'))
    const qty = input.qty ? dot(input.qty) : ''
    if (!qty) at('qty', 'zorunlu')
    else if (Number(qty) <= 0) at('qty', __('sıfırdan büyük olmalı'))
    const typedDiscounts = [input.discount1, input.discount2, input.discount3]
    let discounts = typedDiscounts.map((d, k) => {
      const parsed = parsePercent(d ?? '')
      if (!parsed) at(`discount${k + 1}`, __('0 ile 100 arasında, en çok 2 ondalık'))
      else if (k >= lc.discountLevels && parsed.numerator > 0)
        at(`discount${k + 1}`, __('en çok {discountLevels} iskonto kullanılabilir', { discountLevels: lc.discountLevels }))
      return parsed ?? ratio(0)
    })
    if (!variant || !qty || Number(qty) <= 0) {
      lines.push({ row: base, amounts: undefined })
      continue
    }
    const sellable = await deps.products.sellable(variant.id, lc.date)
    if (!sellable.sellable) at('variantId', sellable.reason || __('ürün satışa kapalı'))
    const uom = input.uomCode ?? sellable.saleUomCode
    // Fiyat bulma (iş kuralı 1): müşteri listesi → belge listesi → varsayılan liste.
    let list: { price: string; includesTax: boolean } | undefined
    let missingRate = ''
    for (const pricelistId of [...lc.pricelistIds, undefined]) {
      const p = await deps.products.price({
        variantId: variant.id,
        qty,
        uom,
        date: lc.date,
        currency: lc.currency,
        ...(pricelistId ? { pricelistId } : {}),
      })
      if (!p.found) continue
      const price = await inDocumentCurrency(p.price, p.currencyCode)
      if (price === undefined) {
        missingRate = p.currencyCode
        continue
      }
      list = { price, includesTax: p.includesTax }
      break
    }
    const typed = input.unitPrice ? dot(input.unitPrice) : undefined
    if (!typed && !list)
      at(
        'unitPrice',
        missingRate
          ? __('liste fiyatı {missingRate}; {date} tarihli kur olmadığı için {currency} fiyatı bulunamadı, birim fiyat girin', { missingRate, date: lc.date, currency: lc.currency })
          : 'fiyat listesinde fiyat yok; birim fiyat girin'
      )
    if (typed && list && !canOverride) {
      const below = UnitPrice.parse(typed, lc.currency).value < UnitPrice.parse(list.price, lc.currency).value
      if (below) at('unitPrice', __('liste fiyatı {price}; altına inmek için iskonto kullanın', { price: list.price }))
    }
    const unitPrice = typed ?? list?.price ?? '0'
    const includesTax = list?.includesTax ?? false
    // Vergi (iş kuralı 4): ürünün vergi grubu, belge tarihindeki oran; yurt dışı → istisna; belirlenmiş alıcı → tevkifat.
    const taxes = (await deps.refs.taxes(sellable.saleTaxIds, lc.date)).filter((t) => t.type === 'vat')
    const vat = foreign ? ratio(0) : taxes.reduce<Ratio>((s, t) => addRate(s, t.rate), ratio(0))
    let withholding = ratio(0)
    let withholdingCode = ''
    if (!foreign && lc.customer.isDesignatedBuyer && sellable.withholdingCode) {
      const rate = await deps.refs.withholdingRate(sellable.withholdingCode)
      if (rate) {
        withholding = rate
        withholdingCode = sellable.withholdingCode
      }
    }
    const calculate = (given: readonly Ratio[]) =>
      computeSalesLine({
        qty,
        unitPrice,
        currency: lc.currency,
        discounts: given,
        taxRate: vat,
        withholding,
        includesTax: includesTax && !foreign,
      })
    // İskonto anlaşmaları (iş kuralı 2): iskonto girilmemiş satıra uygulanır; girilen iskonto (0 dahil) korunur.
    let discountTexts = typedDiscounts.map((d) => dot(d ?? '0') || '0')
    let agreementCodes = ''
    if (agreements.length && typedDiscounts.every((d) => d === undefined)) {
      const gross = calculate([]).gross
      const currencyRate = await rateOf(lc.currency)
      const facts = {
        customerId: lc.customer.id,
        partnerGroupId: lc.customer.groupId,
        variantId: variant.id,
        categoryIds: await deps.products.categoryIds(variant.id),
        qty,
        grossLocal:
          lc.currency === LOCAL_CURRENCY ? gross : currencyRate ? convertMoney(gross, currencyRate, LOCAL_CURRENCY) : undefined,
        date: lc.date,
      }
      const picked = pickAgreements(
        agreements.filter((a) => agreementApplies(a, facts)),
        lc.discountLevels
      )
      if (picked) {
        discountTexts = [0, 1, 2].map((k) => picked.discounts[k] ?? '0')
        discounts = discountTexts.map((d) => parsePercent(d) ?? ratio(0))
        agreementCodes = picked.codes.join(',')
      }
    }
    const amounts = calculate(discounts)
    lines.push({
      amounts,
      row: {
        ...base,
        variant_id: variant.id,
        description: input.description || variant.name,
        qty: amounts ? normalizeQty(qty) : qty,
        uom_code: uom,
        list_price: list?.price ?? null,
        unit_price: UnitPrice.parse(unitPrice, lc.currency).toDecimalString(),
        price_includes_tax: includesTax && !foreign ? 1 : 0,
        discount1: discountTexts[0]!,
        discount2: discountTexts[1]!,
        discount3: discountTexts[2]!,
        agreement_codes: agreementCodes,
        tax_ids: taxes.map((t) => t.id).join(','),
        tax_rate: rateText(vat),
        exemption_code: foreign ? EXPORT_EXEMPTION : '',
        withholding_code: withholdingCode,
        withholding_rate: rateText(withholding),
        line_gross: amounts.gross.toDecimalString(),
        line_discount: amounts.discount.toDecimalString(),
        line_subtotal: amounts.net.toDecimalString(),
        line_tax: amounts.tax.toDecimalString(),
        line_withholding: amounts.withheld.toDecimalString(),
        line_total: amounts.total.toDecimalString(),
        is_optional: input.isOptional ? 1 : 0,
      },
    })
  }
  await dropWithholdingBelowLimit(deps, lc, lines, rateOf)
  // Opsiyonel satırlar teklif toplamına girmez (iş kuralı 13: müşteri seçerse siparişe aktarılır).
  const counted = lines.filter((l) => l.amounts && !l.row.is_optional).map((l) => l.amounts!)
  return { lines, totals: sumSalesLines(counted, lc.currency), issues }
}

/**
 * Kısmi tevkifatın alt sınırı (KDV Genel Uygulama Tebliği I/C-2.1.3.4.1): aynı koddaki satırların KDV
 * dahil toplamı sınırı aşmıyorsa tevkifat uygulanmaz; aşıyorsa tutarın tamamına uygulanır. Opsiyonel
 * satır toplama girmez, kendisi eklenmiş gibi değerlendirilir. Kur yoksa sınır denetlenemez.
 */
async function dropWithholdingBelowLimit(
  deps: SalesDeps,
  lc: LineContext,
  lines: BuiltLine[],
  rateOf: (currency: string) => Promise<string | undefined>
): Promise<void> {
  const partial = lines.flatMap((l, i) => {
    const [n, d] = l.row.withholding_rate.split('/').map(Number)
    return l.amounts && l.row.withholding_code && n! < d! ? [{ i, row: l.row, amounts: l.amounts }] : []
  })
  if (!partial.length) return
  const [limit, rate] = await Promise.all([deps.refs.withholdingLimit(lc.date), rateOf(lc.currency)])
  if (!limit || !rate) return
  const max = Money.parse(limit, LOCAL_CURRENCY)
  const gross = (a: SalesLineAmounts) => a.net.add(a.tax)
  const totals = Map.groupBy(
    partial.filter((l) => !l.row.is_optional),
    (l) => l.row.withholding_code
  )
  for (const { i, row, amounts } of partial) {
    const zero = Money.zero(lc.currency)
    const counted = (totals.get(row.withholding_code) ?? []).reduce((s, l) => s.add(gross(l.amounts)), zero)
    const total = row.is_optional ? counted.add(gross(amounts)) : counted
    const local = lc.currency === LOCAL_CURRENCY ? total : convertMoney(total, rate, LOCAL_CURRENCY)
    if (local.compare(max) > 0) continue
    lines[i] = {
      amounts: { ...amounts, withheld: zero, total: gross(amounts) },
      row: {
        ...row,
        withholding_code: '',
        withholding_rate: '0/1',
        line_withholding: zero.toDecimalString(),
        line_total: gross(amounts).toDecimalString(),
      },
    }
  }
}

/** "3" → "3.000" yerine "3": miktar en sade ondalık metinle saklanır. */
export function normalizeQty(text: string): string {
  const [int, frac = ''] = dot(text).split('.')
  const f = frac.replace(/0+$/, '')
  return `${BigInt(int || '0')}${f ? `.${f}` : ''}`
}
