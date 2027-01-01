/** Bir ürünü hangi tedarikçinin kaça verdiği: geçerli çerçeve sözleşmeler ve tedarikçi fiyatları (ADR-0072). */
import { UnitPrice } from '@atlas/kernel'
import type { SupplierOfferDto } from '../contracts/index.ts'
import { pickSupplierPrice, unitPriceToLocal } from '../domain/purchase.ts'
import { LOCAL_CURRENCY, type PurchaseDeps } from './deps.ts'
import { priceCandidate, supplierNames } from './supplier-prices.ts'

/** Yerel parada ucuzdan pahalıya; kuru olmayanlar sonda. */
export const byPrice = (a: SupplierOfferDto, b: SupplierOfferDto) =>
  !a.unitPriceLocal || !b.unitPriceLocal ? Number(!a.unitPriceLocal) - Number(!b.unitPriceLocal) : comparePrices(a.unitPriceLocal, b.unitPriceLocal)

export const comparePrices = (a: string, b: string) => UnitPrice.parse(a, LOCAL_CURRENCY).value - UnitPrice.parse(b, LOCAL_CURRENCY).value

/** `want`: ürün ve miktar (satın alma biriminde). Dönen işlev aynı kayıtları yeniden okumadan her satır için çalışır. */
export async function offerBook(deps: PurchaseDeps, variantIds: readonly string[], date: string) {
  const ids = [...new Set(variantIds)]
  const empty = ids.length === 0
  const [prices, agreements, names] = await Promise.all([
    empty ? [] : deps.t.supplierPrices.select({ where: { variant_id: { in: ids } } }),
    empty ? [] : deps.t.agreements.find({ status: 'active' }),
    supplierNames(deps),
  ])
  const valid = new Map(agreements.filter((a) => a.valid_from <= date && date <= a.valid_to).map((a) => [a.id, a]))
  const agreed = valid.size ? (await deps.t.agreementLines.select({ where: { variant_id: { in: ids } } })).filter((l) => valid.has(l.agreement_id)) : []
  const rates = new Map<string, string | undefined>([[LOCAL_CURRENCY, '1']])
  for (const c of new Set([...prices.map((p) => p.currency_code), ...[...valid.values()].map((a) => a.currency_code)]))
    if (!rates.has(c)) rates.set(c, await deps.refs.rate(c, date))
  const toLocal = (price: string, currency: string) => {
    const rate = rates.get(currency)
    return currency === LOCAL_CURRENCY ? price : rate ? unitPriceToLocal(price, rate) : ''
  }
  return {
    toLocal,
    offers(variantId: string, qty: string): SupplierOfferDto[] {
      const out = new Map<string, SupplierOfferDto>()
      const mine = prices.filter((p) => p.variant_id === variantId && names.has(p.supplier_id))
      for (const supplierId of new Set(mine.map((p) => p.supplier_id))) {
        const rows = mine.filter((p) => p.supplier_id === supplierId)
        for (const currency of new Set(rows.map((p) => p.currency_code))) {
          const best = pickSupplierPrice(rows.map(priceCandidate), { qty, date, currency })
          if (!best) continue
          const offer: SupplierOfferDto = {
            supplierId,
            supplierName: names.get(supplierId)!.name,
            unitPrice: best.unitPrice,
            currencyCode: currency,
            unitPriceLocal: toLocal(best.unitPrice, currency),
            leadDays: best.leadDays,
            source: 'supplier_price',
            isPreferred: best.isPreferred,
          }
          const known = out.get(supplierId)
          if (!known || byPrice(offer, known) < 0) out.set(supplierId, offer)
        }
      }
      // Sözleşme fiyatı tedarikçinin liste fiyatının önüne geçer (iş kuralı 1).
      for (const l of agreed.filter((x) => x.variant_id === variantId)) {
        const a = valid.get(l.agreement_id)!
        const supplier = names.get(a.supplier_id)
        if (!supplier) continue
        const listed = out.get(a.supplier_id)
        out.set(a.supplier_id, {
          supplierId: a.supplier_id,
          supplierName: supplier.name,
          unitPrice: l.unit_price,
          currencyCode: a.currency_code,
          unitPriceLocal: toLocal(l.unit_price, a.currency_code),
          leadDays: listed?.leadDays ?? null,
          source: 'agreement',
          isPreferred: listed?.isPreferred ?? false,
        })
      }
      return [...out.values()].sort(byPrice)
    },
  }
}
