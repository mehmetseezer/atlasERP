/** Faturası beklenenler (ADR-0072): malı gelmiş ama faturası işlenmemiş siparişler; seçilenlerin taslağı birlikte açılır. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { BillPurchaseOrder, ListBillablePurchaseOrders } from '../../../contracts/index.ts'
import { dmy, formFailure, list, trMoney } from '../form-errors.ts'
import { billUrl } from './orders.controller.ts'

interface Outcome {
  readonly opened: number
  readonly failures: readonly string[]
}

async function page(ctx: HttpRequestContext, outcome?: Outcome): Promise<HttpResponse> {
  const data = await ctx.queries.ask(ListBillablePurchaseOrders, {})
  return respond.view(
    'purchase::billing',
    {
      rows: data.rows.map((r) => ({
        id: r.orderId,
        number: r.number,
        href: ctx.url('orders.show', { id: r.orderId }),
        supplier: r.supplierName,
        supplierHref: `/contacts/partners/${r.supplierId}`,
        received: dmy(r.lastReceipt),
        amount: `${trMoney(r.amount)} ${r.currencyCode}`,
        draft: r.draftBillId ? billUrl(r.draftBillId) : '',
      })),
      total: trMoney(data.totalLocal),
      canBill: data.canBill,
      selectable: data.canBill && data.rows.some((r) => !r.draftBillId),
      opened: outcome?.opened ?? 0,
      failures: outcome?.failures ?? [],
      links: { action: ctx.url('billing.bill') },
    },
    outcome && !outcome.opened ? 422 : undefined
  )
}

export const index = (ctx: HttpRequestContext) => page(ctx)

export async function bill(ctx: HttpRequestContext): Promise<HttpResponse> {
  const wanted = new Set(list(ctx.body.orderIds))
  if (!wanted.size) return page(ctx, { opened: 0, failures: [__('Faturası gelen siparişleri seçin.')] })
  const rows = (await ctx.queries.ask(ListBillablePurchaseOrders, {})).rows.filter((r) => wanted.has(r.orderId))
  const bills: string[] = []
  const failures: string[] = []
  // Her sipariş kendi işlemidir: birinin hatası diğerlerinin taslağını engellemez.
  for (const r of rows) {
    try {
      bills.push((await ctx.commands.dispatch(BillPurchaseOrder, { id: r.orderId, version: r.version })).invoiceId)
    } catch (error) {
      failures.push(`${r.number}: ${formFailure(error).message}`)
    }
  }
  const [only] = bills
  if (wanted.size === 1 && only) return respond.redirect(billUrl(only))
  return page(ctx, { opened: bills.length, failures: failures.length || bills.length ? failures : [__('Seçilen siparişlerde faturalanacak miktar kalmamış.')] })
}
