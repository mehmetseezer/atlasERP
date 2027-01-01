/** Satın alma · Raporlar (Modül Kitapçığı 15.11). */
import { __, translated, decimalText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPurchaseReport } from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, trPrice, trQty } from '../form-errors.ts'

const LEVEL: Record<string, string> = translated({ none: 'Yok', partial: 'Kısmi', full: 'Tamamı' })

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const from = str(ctx.query.from)
  const to = str(ctx.query.to)
  let failure
  let report
  try {
    report = await ctx.queries.ask(GetPurchaseReport, { ...(from ? { from } : {}), ...(to ? { to } : {}) })
  } catch (error) {
    failure = formFailure(error)
    report = await ctx.queries.ask(GetPurchaseReport, {})
  }
  return respond.view(
    'purchase::reports/index',
    {
      from: report.from,
      to: report.to,
      period: `${dmy(report.from)} – ${dmy(report.to)}`,
      bySupplier: report.bySupplier.map((r) => ({ ...r, total: trMoney(r.totalLocal) })),
      byBuyer: report.byBuyer.map((r) => ({ ...r, total: trMoney(r.totalLocal) })),
      withoutOrder: report.withoutOrder?.map((r) => ({ ...r, total: trMoney(r.totalLocal) })) ?? null,
      openOrders: report.openOrders.map((o) => ({
        ...o,
        url: ctx.url('orders.show', { id: o.orderId }),
        expected: dmy(o.expectedDate) || '–',
        receipt: LEVEL[o.receiptStatus] ?? o.receiptStatus,
        total: trMoney(o.totalLocal),
      })),
      lateCount: report.openOrders.filter((o) => o.late).length,
      priceChanges: report.priceChanges.map((p) => ({
        ...p,
        firstText: trPrice(p.first),
        lastText: trPrice(p.last),
        minText: trPrice(p.min),
        maxText: trPrice(p.max),
        changed: p.first !== p.last,
      })),
      exceptions: report.exceptions,
      agreementUsage: report.agreementUsage.map((u) => ({
        ...u,
        url: ctx.url('agreements.show', { id: u.agreementId }),
        validToText: dmy(u.validTo),
        committed: u.qtyCommitted === '0' ? '–' : trQty(u.qtyCommitted),
        ordered: trQty(u.qtyOrdered),
        percent: u.usagePercent ? `%${decimalText(u.usagePercent)}` : '–',
        over: !!u.usagePercent && Number(u.usagePercent) > 100,
      })),
      requisitionLeadDays: report.requisitionLeadDays ? __('{days} gün', { days: decimalText(report.requisitionLeadDays) }) : '–',
      failure,
      links: { self: ctx.url('reports.index'), match: ctx.url('match.index') },
    },
    failure ? 422 : undefined
  )
}
