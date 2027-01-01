/** Satın almacının karar bilgisi ve iş kuyrukları (ADR-0072): tedarikçi kartı, satır bilgisi, belgeler, faturası beklenenler, çalışma alanı. */
import { Money, NotFoundError, convertMoney, divideRounded, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetPurchaseLineInsights,
  GetPurchaseOrderDocuments,
  GetPurchaseWorkspace,
  GetSupplierCard,
  ListBillablePurchaseOrders,
  type BillablePurchaseOrdersDto,
  type PurchaseLineInsightDto,
  type PurchaseOrderDocumentsDto,
  type PurchaseWorkspaceDto,
  type SupplierCardDto,
} from '../contracts/index.ts'
import { changePercent, dueDate, isLateOrder } from '../domain/progress.ts'
import { netUnitPrice, qty } from '../domain/purchase.ts'
import { BILLABLE, billableLines, canSeeBills, isOpen } from './billing.ts'
import { LOCAL_CURRENCY, O_READ, today, type PurchaseDeps } from './deps.ts'
import { comparePrices, offerBook } from './offers.ts'
import { loadOrder, orderLines, orderRule } from './orders.ts'
import type { OrderLineRow, OrderRow } from './rows.ts'
import { aggregate } from './scores.ts'
import { loadSettings } from './settings.ts'
import { supplierNames } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
const zero = () => Money.zero(LOCAL_CURRENCY)
const money = (text: string) => Money.parse(text || '0', LOCAL_CURRENCY)
/** Stok miktarının sondaki sıfırları yazılmaz: "66.000" → "66" */
const plain = (quantity: string) => (quantity.includes('.') ? quantity.replace(/\.?0+$/, '') : quantity)
/** İletildi, teyit için tanınan süre doldu, yanıt yok */
export const ackOverdue = (o: OrderRow, ackDays: number, day: string) =>
  !!o.sent_at && !o.acknowledged_at && o.receipt_status === 'none' && addDays(localDate(new Date(o.sent_at)), ackDays) <= day

/** Satırın faturalanacak miktarına düşen toplam (KDV dahil) */
function shareOf(line: OrderLineRow, billable: string, currency: string): Money {
  const total = BigInt(Money.parse(line.line_total, currency).amount)
  return Money.of(Number(divideRounded(total * BigInt(qty(billable).value), BigInt(qty(line.qty_ordered).value), 'half-up')), currency)
}

const visible = async (deps: PurchaseDeps, ctx: Ctx, where: Parameters<PurchaseDeps['t']['orders']['select']>[0]) =>
  deps.t.orders.select({ ...where, anyOf: [await orderRule(ctx)] })

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function insightQueryHandlers(deps: PurchaseDeps) {
  const card: QueryHandlerRegistration<{ supplierId: string; excludeOrderId?: string }, SupplierCardDto> = {
    query: GetSupplierCard,
    access: O_READ,
    async handle({ supplierId, excludeOrderId }, ctx) {
      const supplier = await deps.partners.get(supplierId)
      if (!supplier) throw new NotFoundError(__('Tedarikçi bulunamadı.'))
      const day = today(ctx)
      const [open, recent, balance, scores] = await Promise.all([
        visible(deps, ctx, { where: { supplier_id: supplierId, status: 'confirmed' } }),
        visible(deps, ctx, {
          where: { supplier_id: supplierId, status: { in: ['confirmed', 'done'] } },
          orderBy: [
            ['order_date', 'desc'],
            ['number', 'desc'],
          ],
          limit: 4,
        }),
        deps.modules.has('finance') ? deps.bills.balance(supplierId) : null,
        (await ctx.can('purchase.supplier-score.read')) ? deps.t.supplierScores.find({ supplier_id: supplierId }) : null,
      ])
      const others = open.filter((o) => o.id !== excludeOrderId)
      const score = scores && aggregate(scores.filter((s) => s.period >= addDays(day, -365).slice(0, 7)), supplierId, supplier.name, '')
      const overdue = balance && money(balance.overdue)
      return {
        supplierId,
        riskStatus: supplier.riskStatus,
        payable: balance && zero().subtract(money(balance.balance)).toDecimalString(),
        overdue: overdue && (overdue.isNegative() ? zero().subtract(overdue) : overdue).toDecimalString(),
        openOrders: others.reduce((s, o) => s.add(money(o.total_local)), zero()).toDecimalString(),
        openOrderCount: others.length,
        lateOrderCount: others.filter((o) => isLateOrder({ status: o.status, receiptStatus: o.receipt_status, dueDate: dueDate(o) }, day)).length,
        onTimeRate: score ? score.onTimeRate : null,
        returnRate: score ? score.returnRate : null,
        recentOrders: recent
          .filter((o) => o.id !== excludeOrderId)
          .slice(0, 3)
          .map((o) => ({ id: o.id, number: o.number, date: o.order_date, total: o.total, currencyCode: o.currency_code })),
      }
    },
  }

  const lines: QueryHandlerRegistration<{ id: string }, PurchaseLineInsightDto[]> = {
    query: GetPurchaseLineInsights,
    access: O_READ,
    validate: readId,
    async handle({ id }, ctx) {
      const o = await loadOrder(deps, ctx, id)
      const rows = await orderLines(deps, id)
      if (!rows.length) return []
      const day = today(ctx)
      const variantIds = [...new Set(rows.map((l) => l.variant_id))]
      const [names, history, book] = await Promise.all([
        supplierNames(deps),
        deps.t.orderLines.select({ where: { variant_id: { in: variantIds } } }),
        offerBook(deps, variantIds, day),
      ])
      const past = new Map(
        (await visible(deps, ctx, { where: { id: { in: [...new Set(history.map((l) => l.order_id))] }, currency_code: o.currency_code, status: { in: ['confirmed', 'done'] } } }))
          .filter((x) => x.id !== id)
          .map((x) => [x.id, x])
      )
      const stock = new Map<string, Awaited<ReturnType<PurchaseDeps['warehouses']['availability']>>>()
      const units = new Map<string, string>()
      for (const l of rows) {
        const key = `${l.variant_id}:${l.uom_code}`
        if (deps.modules.has('stock') && !stock.has(key)) stock.set(key, await deps.warehouses.availability({ variantId: l.variant_id, uomCode: l.uom_code, warehouseId: o.warehouse_id }))
        if (!units.has(l.variant_id)) units.set(l.variant_id, (await deps.products.purchasable(l.variant_id)).purchaseUomCode)
      }
      return rows.map((l) => {
        const s = stock.get(`${l.variant_id}:${l.uom_code}`)
        const net = netUnitPrice(l.line_subtotal, l.qty_ordered)
        const last = history
          .filter((h) => h.variant_id === l.variant_id && h.uom_code === l.uom_code && past.has(h.order_id))
          .sort((a, b) => {
            const [x, y] = [past.get(a.order_id)!, past.get(b.order_id)!]
            return y.order_date.localeCompare(x.order_date) || y.confirmed_at.localeCompare(x.confirmed_at)
          })[0]
        const from = last && past.get(last.order_id)!
        const lastPrice = last ? netUnitPrice(last.line_subtotal, last.qty_ordered) : ''
        // Tedarikçi fiyatı satın alma birimindedir; başka birimdeki satırla karşılaştırılmaz.
        const best = l.uom_code === units.get(l.variant_id) ? book.offers(l.variant_id, l.qty_ordered).find((x) => x.supplierId !== o.supplier_id && x.unitPriceLocal) : undefined
        const mine = book.toLocal(net, o.currency_code)
        return {
          lineId: l.id,
          available: s ? plain(s.available) : null,
          incoming: s ? plain(s.incoming) : null,
          last: from
            ? { unitPrice: lastPrice, date: from.order_date, number: from.number, supplierName: names.get(from.supplier_id)?.name ?? '', changePercent: changePercent(net, lastPrice) }
            : null,
          cheaper:
            best && mine && comparePrices(best.unitPriceLocal, mine) < 0
              ? { supplierId: best.supplierId, supplierName: best.supplierName, unitPrice: best.unitPrice, currencyCode: best.currencyCode, leadDays: best.leadDays }
              : null,
        }
      })
    },
  }

  const documents: QueryHandlerRegistration<{ id: string }, PurchaseOrderDocumentsDto> = {
    query: GetPurchaseOrderDocuments,
    access: O_READ,
    validate: readId,
    async handle({ id }, ctx) {
      const o = await loadOrder(deps, ctx, id)
      const [receipts, bills, returns, openMismatches] = await Promise.all([
        deps.modules.has('stock') ? deps.warehouses.receipts(o.id) : undefined,
        deps.modules.has('finance') ? deps.bills.orderBills(o.id) : null,
        (await ctx.can('purchase.return.read')) ? deps.t.returns.find({ order_id: o.id }, { orderBy: [['created_at', 'asc']] }) : [],
        deps.t.matchExceptions.count({ order_id: o.id, status: 'open' }),
      ])
      return {
        receipts: receipts ?? null,
        bills,
        returns: returns.map((r) => ({ id: r.id, number: r.number, status: r.status, date: r.return_date })),
        openMismatches,
      }
    },
  }

  const billable: QueryHandlerRegistration<Record<string, never>, BillablePurchaseOrdersDto> = {
    query: ListBillablePurchaseOrders,
    access: O_READ,
    async handle(_input, ctx) {
      const orders = await visible(deps, ctx, { where: { status: { in: BILLABLE }, bill_status: { in: ['none', 'partial'] } } })
      const ids = orders.map((o) => o.id)
      const [all, moves, names, sees, creates] = await Promise.all([
        ids.length ? deps.t.orderLines.select({ where: { order_id: { in: ids } } }) : [],
        ids.length ? deps.t.moves.select({ where: { order_id: { in: ids }, kind: 'receipt', is_cancelled: 0 } }) : [],
        supplierNames(deps),
        canSeeBills(deps, ctx),
        ctx.can('finance.vendor-bill.create'),
      ])
      const byOrder = Map.groupBy(all, (l) => l.order_id)
      const received = Map.groupBy(moves, (m) => m.order_id)
      const rows: Array<BillablePurchaseOrdersDto['rows'][number]> = []
      let total = zero()
      for (const o of orders) {
        const open = billableLines(o, byOrder.get(o.id) ?? [])
        if (!open.length) continue
        const amount = open.reduce((s, b) => s.add(shareOf(b.line, b.qty, o.currency_code)), Money.zero(o.currency_code))
        const local = o.currency_code === LOCAL_CURRENCY ? amount : convertMoney(amount, o.rate, LOCAL_CURRENCY)
        total = total.add(local)
        const last = (received.get(o.id) ?? []).reduce((m, x) => (x.created_at > m ? x.created_at : m), '')
        rows.push({
          orderId: o.id,
          version: o.version,
          number: o.number,
          supplierId: o.supplier_id,
          supplierName: names.get(o.supplier_id)?.name ?? '',
          currencyCode: o.currency_code,
          amount: amount.toDecimalString(),
          amountLocal: local.toDecimalString(),
          lastReceipt: last ? localDate(new Date(last)) : '',
          draftBillId: sees ? ((await deps.bills.billsOf(o.id)).find(isOpen)?.id ?? null) : null,
        })
      }
      rows.sort((a, b) => (a.lastReceipt || '9').localeCompare(b.lastReceipt || '9') || a.number.localeCompare(b.number))
      return { rows, totalLocal: total.toDecimalString(), canBill: sees && creates }
    },
  }

  const workspace: QueryHandlerRegistration<Record<string, never>, PurchaseWorkspaceDto> = {
    query: GetPurchaseWorkspace,
    access: O_READ,
    async handle(_input, ctx) {
      const day = today(ctx)
      const week = addDays(day, 7)
      const [active, month, names, settings, mismatches] = await Promise.all([
        visible(deps, ctx, { where: { status: { in: ['draft', 'pending_approval', 'confirmed'] } } }),
        visible(deps, ctx, { where: { status: { in: ['confirmed', 'done'] }, order_date: { from: `${day.slice(0, 7)}-01` } } }),
        supplierNames(deps),
        loadSettings(deps),
        deps.t.matchExceptions.find({ status: 'open' }),
      ])
      const work = (o: OrderRow) => ({ id: o.id, number: o.number, supplierName: names.get(o.supplier_id)?.name ?? '', dueDate: dueDate(o), total: o.total, currencyCode: o.currency_code })
      const waiting = active.filter((o) => o.status === 'confirmed' && o.receipt_status !== 'full').sort((a, b) => dueDate(a).localeCompare(dueDate(b)))
      const late = waiting.filter((o) => dueDate(o) && dueDate(o) < day)
      const owned = mismatches.length ? new Set((await visible(deps, ctx, { where: { id: { in: mismatches.map((m) => m.order_id) } } })).map((o) => o.id)) : new Set<string>()
      return {
        monthTotalLocal: month.reduce((s, o) => s.add(money(o.total_local)), zero()).toDecimalString(),
        monthOrderCount: month.length,
        draftOrders: active.filter((o) => o.status === 'draft').length,
        approvalOrders: active.filter((o) => o.status === 'pending_approval').map(work),
        lateOrders: late.map((o) => ({ ...work(o), daysLate: daysBetween(dueDate(o), day) })),
        unsentOrders: waiting.filter((o) => o.receipt_status === 'none' && !o.sent_at).map(work),
        unacknowledgedOrders: waiting.filter((o) => ackOverdue(o, settings.ack_days, day)).map((o) => ({ ...work(o), sentAt: localDate(new Date(o.sent_at)) })),
        toReceive: waiting.length,
        upcoming: waiting.filter((o) => dueDate(o) >= day && dueDate(o) <= week).map((o) => ({ ...work(o), partial: o.receipt_status === 'partial', acknowledged: !!o.acknowledged_at })),
        openMismatches: mismatches.filter((m) => owned.has(m.order_id)).length,
      }
    },
  }
  return [card, lines, documents, billable, workspace]
}
