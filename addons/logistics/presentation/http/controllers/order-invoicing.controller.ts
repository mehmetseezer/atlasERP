/** Nakliye · Faturalanacak işler: müşteriye göre toplanır, seçilenler tek fatura taslağı olur. */
import { __, amountText, dateText } from '@atlas/kernel'
import { localDate, respond, sumDecimals, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { InvoiceOrders, ListInvoiceableOrders } from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'

const picked = (ctx: HttpRequestContext): string[] => [ctx.body.ids ?? []].flat().map(String)

async function page(ctx: HttpRequestContext, ids: readonly string[] | null, failure: FormFailure | null, status?: number): Promise<HttpResponse> {
  const today = localDate(new Date())
  const rows = await ctx.queries.ask(ListInvoiceableOrders, {})
  const late = rows.filter((r) => r.dueOn < today).length
  return respond.view(
    'logistics::orders/invoicing',
    {
      failure,
      late: late ? __('{count} işin fatura süresi geçti. Fatura, taşımanın bittiği günden başlayarak en geç 7 gün içinde düzenlenir; ay sonunu beklemeden haftada bir toplayın.', { count: String(late) }) : '',
      customers: [...Map.groupBy(rows, (r) => r.customerId)].map(([id, list]) => ({
        id,
        name: list[0]!.customerName || __('Görülemeyen müşteri'),
        total: amountText(sumDecimals(list.map((r) => r.amount))),
        rows: list.map((r) => ({
          id: r.id,
          number: r.number,
          href: ctx.url('orders.show', { id: r.id }),
          route: r.cancelled ? __('{route} (iptal edildi, yalnızca ek ücret)', { route: r.route }) : r.route,
          ref: r.customerRef,
          date: dateText(r.date),
          dueOn: dateText(r.dueOn),
          late: r.dueOn < today,
          amount: amountText(r.amount),
          podMissing: r.podMissing,
          checked: !r.podMissing && (ids ? ids.includes(r.id) : true),
        })),
      })),
      links: { index: ctx.url('orders.index'), submit: ctx.url('orders.invoicing-save') },
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, null, null)

export async function submit(ctx: HttpRequestContext): Promise<HttpResponse> {
  const ids = picked(ctx)
  try {
    const { invoiceId } = await ctx.commands.dispatch(InvoiceOrders, { ids })
    return respond.redirect((await ctx.can('finance.invoice.read')) ? `/finance/invoices/${invoiceId}` : ctx.url('orders.invoicing'))
  } catch (error) {
    return page(ctx, ids, formFailure(error), 422)
  }
}
