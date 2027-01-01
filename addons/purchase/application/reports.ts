/**
 * Satın alma raporları (Modül Kitapçığı 15.11): satın alma özeti (tedarikçi, alıcı), açık
 * siparişler ve geciken teslimatlar, fiyat değişim analizi, eşleştirme farkları ve talep–sipariş
 * süresi. Tutarlar yerel para biriminde, kuruş hassasiyetinde toplanır.
 */
import { Money, Quantity, ValidationError, __ } from '@atlas/kernel'
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPurchaseReport, type MatchStatusDto, type PurchaseReportDto } from '../contracts/index.ts'
import { DATE, LOCAL_CURRENCY, today, type PurchaseDeps } from './deps.ts'
import { statusOf, usage } from './agreements.ts'
import { orderScope } from './orders.ts'
import type { OrderRow } from './rows.ts'
import { supplierNames, variantNames } from './supplier-prices.ts'

const REPORT = { permission: 'purchase.report.read' } as const
const DAY = 86_400_000

const minusDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10)
const price = (text: string) => Quantity.parse(text || '0', 'price', 4)

function sumLocal(rows: readonly OrderRow[]): string {
  return rows
    .reduce((s, o) => s.add(Money.parse(o.total_local, LOCAL_CURRENCY)), Money.zero(LOCAL_CURRENCY))
    .toDecimalString()
}

export function reportQueryHandlers(deps: PurchaseDeps) {
  const report: QueryHandlerRegistration<{ from?: string; to?: string }, PurchaseReportDto> = {
    query: GetPurchaseReport,
    access: REPORT,
    validate(input) {
      const r = new InputReader(input)
      const from = r.text('from', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      const to = r.text('to', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      r.done()
      if (from && to && from > to)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'to', message: __('başlangıçtan önce olamaz') }])
      return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
    },
    async handle(input, ctx) {
      const now = today(ctx)
      const to = input.to ?? now
      const from = input.from ?? minusDays(to, 90)
      const scope = await orderScope(ctx)
      const [all, suppliers, variants, users] = await Promise.all([
        deps.t.orders.find(
          {},
          {
            orderBy: [
              ['order_date', 'asc'],
              ['created_at', 'asc'],
            ],
          }
        ),
        supplierNames(deps),
        variantNames(deps),
        deps.refs.users(),
      ])
      const visible = all.filter(scope)
      const placed = visible.filter(
        (o) => (o.status === 'confirmed' || o.status === 'done') && o.order_date >= from && o.order_date <= to
      )

      const group = <K extends string | null>(key: (o: OrderRow) => K) => {
        const map = new Map<K, OrderRow[]>()
        for (const o of placed) map.set(key(o), [...(map.get(key(o)) ?? []), o])
        return map
      }
      const bySupplier = [...group((o) => o.supplier_id)].map(([supplierId, rows]) => ({
        supplierId,
        supplierName: suppliers.get(supplierId)?.name ?? '',
        orderCount: rows.length,
        totalLocal: sumLocal(rows),
      }))
      const userNames = new Map(users.map((u) => [u.id, u.name]))
      const byBuyer = [...group((o) => o.buyer_user_id)].map(([buyerUserId, rows]) => ({
        buyerUserId,
        buyerName: buyerUserId ? (userNames.get(buyerUserId) ?? '') : __('Atanmamış'),
        orderCount: rows.length,
        totalLocal: sumLocal(rows),
      }))
      const byTotal = (a: { totalLocal: string }, b: { totalLocal: string }) =>
        price(b.totalLocal).compare(price(a.totalLocal))
      bySupplier.sort(byTotal)
      byBuyer.sort(byTotal)

      const unordered = deps.modules.has('finance') ? await deps.bills.unordered(from, to) : null
      const outside = new Map<string, { supplierId: string; supplierName: string; billCount: number; total: Money }>()
      for (const b of unordered ?? []) {
        const row = outside.get(b.partnerId) ?? { supplierId: b.partnerId, supplierName: b.partnerName, billCount: 0, total: Money.zero(LOCAL_CURRENCY) }
        const amount = Money.parse(b.totalLocal, LOCAL_CURRENCY)
        outside.set(b.partnerId, { ...row, billCount: row.billCount + (b.isReturn ? 0 : 1), total: b.isReturn ? row.total.subtract(amount) : row.total.add(amount) })
      }
      const withoutOrder = unordered && [...outside.values()].map(({ total, ...r }) => ({ ...r, totalLocal: total.toDecimalString() })).sort(byTotal)

      const openOrders = visible
        .filter((o) => o.status === 'confirmed' && o.receipt_status !== 'full')
        .map((o) => ({
          orderId: o.id,
          number: o.number,
          supplierName: suppliers.get(o.supplier_id)?.name ?? '',
          expectedDate: o.expected_date,
          receiptStatus: o.receipt_status,
          totalLocal: o.total_local,
          late: !!o.expected_date && o.expected_date < now,
        }))
        .sort((a, b) => Number(b.late) - Number(a.late) || a.expectedDate.localeCompare(b.expectedDate))

      // Fiyat değişimi: dönemdeki onaylı siparişlerin satırları, ürün × para birimi.
      const placedById = new Map(placed.map((o) => [o.id, o]))
      const lines = (await deps.t.orderLines.find({})).filter((l) => placedById.has(l.order_id))
      const prices = new Map<string, Array<{ date: string; price: string; currency: string; variantId: string }>>()
      for (const l of lines) {
        const o = placedById.get(l.order_id)!
        const key = `${l.variant_id}|${o.currency_code}`
        prices.set(key, [
          ...(prices.get(key) ?? []),
          { date: o.order_date, price: l.unit_price, currency: o.currency_code, variantId: l.variant_id },
        ])
      }
      const priceChanges = [...prices.values()]
        .map((list) => {
          const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date))
          const byPrice = [...list].sort((a, b) => price(a.price).compare(price(b.price)))
          const v = variants.get(sorted[0]!.variantId)
          return {
            variantId: sorted[0]!.variantId,
            variantCode: v?.code ?? '',
            variantName: v?.name ?? '',
            currencyCode: sorted[0]!.currency,
            first: sorted[0]!.price,
            last: sorted.at(-1)!.price,
            min: byPrice[0]!.price,
            max: byPrice.at(-1)!.price,
            purchases: list.length,
          }
        })
        .sort((a, b) => a.variantCode.localeCompare(b.variantCode))

      const exceptions: Record<MatchStatusDto, number> = { open: 0, accepted: 0, rejected: 0, void: 0 }
      const visibleIds = new Set(visible.map((o) => o.id))
      for (const e of await deps.t.matchExceptions.find({})) if (visibleIds.has(e.order_id)) exceptions[e.status]++

      // Talep onayından ilk siparişin açılışına geçen süre (gün, bir ondalık).
      const reqLines = (await deps.t.requisitionLines.find({})).filter((l) => l.order_id)
      const orderCreated = new Map(all.map((o) => [o.id, o.created_at]))
      let totalMs = 0
      let count = 0
      for (const r of await deps.t.requisitions.find({})) {
        if (!r.approved_at) continue
        const firsts = reqLines
          .filter((l) => l.requisition_id === r.id)
          .map((l) => orderCreated.get(l.order_id!))
          .filter((x): x is string => !!x)
          .sort()
        if (!firsts.length) continue
        totalMs += Math.max(0, Date.parse(firsts[0]!) - Date.parse(r.approved_at))
        count++
      }
      const tenths = count ? Math.round((totalMs * 10) / (DAY * count)) : 0
      const requisitionLeadDays = count ? `${Math.floor(tenths / 10)}.${tenths % 10}` : ''

      const agreementUsage = []
      for (const a of await deps.t.agreements.find({ status: 'active' }, { orderBy: [['valid_to', 'asc']] })) {
        const status = statusOf(a, now)
        if (status !== 'active' && status !== 'expired') continue
        for (const l of await deps.t.agreementLines.find({ agreement_id: a.id }, { orderBy: [['sequence', 'asc']] }))
          agreementUsage.push({
            agreementId: a.id,
            number: a.number,
            supplierName: suppliers.get(a.supplier_id)?.name ?? '',
            status,
            validTo: a.valid_to,
            variantName: variants.get(l.variant_id)?.name ?? '',
            qtyCommitted: l.qty_committed,
            qtyOrdered: l.qty_ordered,
            usagePercent: usage(l),
          })
      }

      return {
        from,
        to,
        bySupplier,
        byBuyer,
        withoutOrder,
        openOrders,
        priceChanges,
        exceptions,
        requisitionLeadDays,
        agreementUsage,
      }
    },
  }
  return [report]
}
