/** Faturalanacaklar (ADR-0070): faturalanabilir miktarı olan siparişler tek listede; seçilenlerin taslağı birlikte açılır. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { InvoiceSalesOrder, ListBillableOrders } from '../../../contracts/index.ts'
import { dmy, trMoney } from '../../../application/format.ts'
import { formFailure, list } from '../form-errors.ts'
import { invoiceUrl } from './documents.controller.ts'

interface Outcome {
  readonly opened: number
  readonly failures: readonly string[]
}

async function page(ctx: HttpRequestContext, outcome?: Outcome): Promise<HttpResponse> {
  const data = await ctx.queries.ask(ListBillableOrders, {})
  return respond.view(
    'sales::billing',
    {
      rows: data.rows.map((r) => ({
        id: r.orderId,
        number: r.number,
        href: ctx.url('orders.show', { id: r.orderId }),
        customer: r.customerName,
        customerHref: `/contacts/partners/${r.customerId}`,
        delivered: dmy(r.lastDelivery),
        amount: `${trMoney(r.amount)} ${r.currencyCode}`,
        draft: r.draftInvoiceId ? invoiceUrl(r.draftInvoiceId) : '',
      })),
      total: trMoney(data.totalLocal),
      canInvoice: data.canInvoice,
      selectable: data.canInvoice && data.rows.some((r) => !r.draftInvoiceId),
      opened: outcome?.opened ?? 0,
      failures: outcome?.failures ?? [],
      links: { action: ctx.url('billing.invoice') },
    },
    outcome && !outcome.opened ? 422 : undefined
  )
}

export const index = (ctx: HttpRequestContext) => page(ctx)

export async function invoice(ctx: HttpRequestContext): Promise<HttpResponse> {
  const wanted = new Set(list(ctx.body.orderIds))
  if (!wanted.size) return page(ctx, { opened: 0, failures: [__('Faturalanacak siparişleri seçin.')] })
  const rows = (await ctx.queries.ask(ListBillableOrders, {})).rows.filter((r) => wanted.has(r.orderId))
  const invoices: string[] = []
  const failures: string[] = []
  // Her sipariş kendi işlemidir: birinin hatası diğerlerinin taslağını engellemez.
  for (const r of rows) {
    try {
      invoices.push((await ctx.commands.dispatch(InvoiceSalesOrder, { id: r.orderId, version: r.version })).invoiceId)
    } catch (error) {
      failures.push(`${r.number}: ${formFailure(error).message}`)
    }
  }
  const [only] = invoices
  if (wanted.size === 1 && only) return respond.redirect(invoiceUrl(only))
  return page(ctx, { opened: invoices.length, failures: failures.length || invoices.length ? failures : [__('Seçilen siparişlerde faturalanacak miktar kalmamış.')] })
}
