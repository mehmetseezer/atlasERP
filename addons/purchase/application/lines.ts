/**
 * Sipariş satırı hesabı (Modül Kitapçığı 15.4 purchase_order_lines, iş kuralı 1): satın
 * alınabilirlik, birim, varsayılan fiyat, iskonto, alış KDV'si, alıcı tevkifatı ve tutarlar.
 * Satırlar her kayıtta baştan hesaplanır; belge toplamı satır toplamlarıdır.
 */
import { UnitPrice, ratio, type Ratio, __ } from '@atlas/kernel'
import { ID, InputReader, type InputIssue } from '@atlas/sdk'
import type { PurchaseOrderLineInput } from '../contracts/index.ts'
import {
  addRate,
  computePurchaseLine,
  normalizeQty,
  parsePercent,
  percentText,
  rateText,
  sumPurchaseLines,
  type DocumentTotals,
  type PriceSource,
  type PurchaseLineAmounts,
} from '../domain/purchase.ts'
import { DATE, type PurchaseDeps } from './deps.ts'
import type { OrderLineRow } from './rows.ts'
import { resolvePrice } from './supplier-prices.ts'

export const QTY = /^\d{1,12}(?:[.,]\d{1,3})?$/
export const PRICE = /^\d{1,15}(?:[.,]\d{1,4})?$/
export const MAX_LINES = 200
const dot = (s: string) => s.replace(',', '.')

/** Satır girdilerini okur; hatalar `lines.<sıra>.<alan>` yolunda toplanır. */
export function readLines(r: InputReader, raw: unknown): PurchaseOrderLineInput[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('liste olmalı') })
    return []
  }
  if (raw.length > MAX_LINES) r.issues.push({ path: 'lines', message: __('en çok {MAX_LINES} satır olabilir', { MAX_LINES }) })
  return raw.slice(0, MAX_LINES).map((item, i) => {
    const l = new InputReader(item)
    const out: Record<string, string> = {
      variantId: l.text('variantId', { required: true, pattern: ID }) ?? '',
      qty: dot(
        l.text('qty', { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı pozitif sayı') }) ?? ''
      ),
    }
    const put = (k: string, v: string | undefined) => {
      if (v) out[k] = v
    }
    put('description', l.text('description', { max: 500 }))
    put('uomCode', l.text('uomCode', { pattern: /^[A-Z0-9]{1,3}$/ }))
    put('unitPrice', l.text('unitPrice', { pattern: PRICE, patternMessage: __('en çok 4 ondalıklı sayı') }))
    put('discount', l.text('discount', { max: 6 }))
    put('withholdingCode', l.text('withholdingCode', { pattern: /^\d{3}$/ }))
    put('expectedDate', l.text('expectedDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG') }))
    put('requisitionLineId', l.text('requisitionLineId', { pattern: ID }))
    r.absorb(`lines.${i}`, l)
    return out as unknown as PurchaseOrderLineInput
  })
}

export interface LineContext {
  readonly orderId?: string
  readonly supplierId: string
  readonly currency: string
  readonly date: string
  /** Çerçeve sözleşme fiyatı (v1.1): varyant → fiyat */
  readonly agreementPrices?: ReadonlyMap<string, string>
}

export type BuiltRow = Omit<
  OrderLineRow,
  'id' | 'company_id' | 'order_id' | 'qty_received' | 'qty_billed' | 'qty_returned' | 'qty_waived'
>

export interface BuiltLine {
  readonly row: BuiltRow
  readonly amounts: PurchaseLineAmounts
}

export async function buildLines(
  deps: PurchaseDeps,
  lc: LineContext,
  inputs: readonly PurchaseOrderLineInput[]
): Promise<{ lines: BuiltLine[]; totals: DocumentTotals; issues: InputIssue[] }> {
  const issues: InputIssue[] = []
  const lines: BuiltLine[] = []
  const variants = new Map((await deps.products.variants()).map((v) => [v.id, v]))
  const withholdings = new Map((await deps.refs.withholdings()).map((w) => [w.code, w.rate]))
  for (const [i, input] of inputs.entries()) {
    const at = (field: string, message: string) => issues.push({ path: `lines.${i}.${field}`, message })
    const variant = variants.get(input.variantId)
    if (!variant) at('variantId', __('ürün bulunamadı'))
    const q = input.qty ? dot(input.qty) : ''
    if (!q) at('qty', 'zorunlu')
    else if (Number(q) <= 0) at('qty', __('sıfırdan büyük olmalı'))
    const discount = parsePercent(input.discount ?? '')
    if (!discount) at('discount', __('0 ile 100 arasında, en çok 2 ondalık'))
    let withholding: Ratio = ratio(0)
    if (input.withholdingCode) {
      const rate = withholdings.get(input.withholdingCode)
      if (!rate) at('withholdingCode', __('tevkifat kodu bulunamadı'))
      else withholding = rate
    }
    if (!variant || !q || Number(q) <= 0 || !discount) continue
    const purchasable = await deps.products.purchasable(variant.id)
    if (!purchasable.purchasable) at('variantId', purchasable.reason || __('ürün satın almaya kapalı'))
    const uom = input.uomCode ?? purchasable.purchaseUomCode
    let unitPrice = input.unitPrice ? dot(input.unitPrice) : ''
    let source: PriceSource = 'manual'
    const resolved = await resolvePrice(
      deps,
      {
        supplierId: lc.supplierId,
        variantId: variant.id,
        qty: q,
        date: lc.date,
        currency: lc.currency,
        ...(lc.orderId ? { excludeOrderId: lc.orderId } : {}),
      },
      lc.agreementPrices?.get(variant.id)
    )
    if (!unitPrice) {
      if (!resolved.found) {
        at('unitPrice', __('tedarikçi fiyatı, sözleşme ya da son alış fiyatı yok; birim fiyat girin'))
        continue
      }
      unitPrice = resolved.unitPrice
      source = resolved.source || 'manual'
    }
    const taxes = (await deps.refs.taxes(purchasable.purchaseTaxIds, lc.date)).filter((t) => t.type === 'vat')
    const vat = taxes.reduce<Ratio>((s, t) => addRate(s, t.rate), ratio(0))
    const amounts = computePurchaseLine({
      qty: q,
      unitPrice,
      currency: lc.currency,
      discount,
      taxRate: vat,
      withholding,
    })
    lines.push({
      amounts,
      row: {
        sequence: (i + 1) * 10,
        variant_id: variant.id,
        supplier_product_code: resolved.supplierProductCode,
        description: input.description || variant.name,
        qty_ordered: normalizeQty(q),
        uom_code: uom,
        unit_price: UnitPrice.parse(unitPrice, lc.currency).toDecimalString(),
        price_source: source,
        discount: percentText(discount),
        tax_ids: taxes.map((t) => t.id).join(','),
        tax_rate: rateText(vat),
        withholding_code: input.withholdingCode ?? '',
        withholding_rate: rateText(withholding),
        line_gross: amounts.gross.toDecimalString(),
        line_discount: amounts.discount.toDecimalString(),
        line_subtotal: amounts.net.toDecimalString(),
        line_tax: amounts.tax.toDecimalString(),
        line_withholding: amounts.withheld.toDecimalString(),
        line_total: amounts.total.toDecimalString(),
        expected_date: input.expectedDate ?? '',
        requisition_line_id: input.requisitionLineId ?? null,
        cost_center_id: null,
      },
    })
  }
  return {
    lines,
    totals: sumPurchaseLines(
      lines.map((l) => l.amounts),
      lc.currency
    ),
    issues,
  }
}

/** Kayıtlı satırı yeniden hesaplama girdisine çevirir (fiyat kaynağı elle değilse yeniden bulunur). */
export const lineInput = (l: OrderLineRow): PurchaseOrderLineInput => ({
  variantId: l.variant_id,
  description: l.description,
  qty: l.qty_ordered,
  uomCode: l.uom_code,
  ...(l.price_source === 'manual' ? { unitPrice: l.unit_price } : {}),
  discount: l.discount,
  ...(l.withholding_code ? { withholdingCode: l.withholding_code } : {}),
  ...(l.expected_date ? { expectedDate: l.expected_date } : {}),
  ...(l.requisition_line_id ? { requisitionLineId: l.requisition_line_id } : {}),
})
