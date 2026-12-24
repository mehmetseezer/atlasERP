/**
 * İadeden iade faturası (Modül Kitapçığı sales, iş kuralı 10): onaylı iadenin miktarı finance'ta
 * siparişin kesinleşmiş faturalarına dağıtılır ve fatura başına bir iade taslağı açılır. İadenin açık
 * taslağı varken yenisi açılmaz. İade şekli "yerine ürün gönderimi" olan iade faturalanmaz.
 */
import { DomainError, NotFoundError } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetSalesReturnInvoicing, InvoiceSalesReturn, type SalesReturnInvoicingDto } from '../contracts/index.ts'
import { qty, qtyText } from '../domain/fulfilment.ts'
import type { SalesDeps } from './deps.ts'
import { assertStatus } from './documents.ts'
import type { ReturnInvoiceRequest } from './ports/catalog.ts'
import { RETURN_RESOURCE, R_READ, loadReturn } from './returns.ts'
import type { ReturnRow } from './rows.ts'

/** Miktarlar sipariş satırı başına toplanır; toplam, siparişin faturalanacak bütün onaylı iadeleridir. */
async function invoiceRequest(deps: SalesDeps, r: ReturnRow): Promise<ReturnInvoiceRequest> {
  const own = new Map<string, { qty: string; uomCode: string }>()
  const total = new Map<string, string>()
  const sum = (a: string | undefined, b: string) => qtyText(qty(a ?? '0').add(qty(b)))
  const confirmed = await deps.t.returns.find({ order_id: r.order_id, status: 'confirmed' })
  for (const other of confirmed.filter((x) => x.refund_method === 'credit_note'))
    for (const l of await deps.t.returnLines.find({ return_id: other.id }, { orderBy: [['sequence', 'asc']] })) {
      total.set(l.order_line_id, sum(total.get(l.order_line_id), l.qty))
      if (other.id === r.id)
        own.set(l.order_line_id, { qty: sum(own.get(l.order_line_id)?.qty, l.qty), uomCode: l.uom_code ?? '' })
    }
  return {
    returnId: r.id,
    orderId: r.order_id,
    lines: [...own].map(([lineId, l]) => ({ lineId, ...l, returnedQty: total.get(lineId)! })),
  }
}

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function returnInvoicingQueryHandlers(deps: SalesDeps) {
  const get: QueryHandlerRegistration<{ id: string }, SalesReturnInvoicingDto> = {
    query: GetSalesReturnInvoicing,
    access: R_READ,
    async handle(input, ctx) {
      const r = await loadReturn(deps, ctx, input.id)
      if (
        r.status !== 'confirmed' ||
        r.refund_method !== 'credit_note' ||
        !deps.modules.has('finance') ||
        !(await ctx.can('finance.invoice.read'))
      )
        return { canInvoice: false, invoices: [] }
      const found = await deps.finance.returnInvoices(await invoiceRequest(deps, r))
      return {
        canInvoice: found.canCreate && (await ctx.can('finance.invoice.create')),
        invoices: found.invoices,
      }
    },
  }
  return [get]
}

export function returnInvoicingCommandHandlers(deps: SalesDeps) {
  const invoice: CommandHandlerRegistration<{ id: string }, { invoiceIds: readonly string[]; created: boolean }> = {
    command: InvoiceSalesReturn,
    // Taslağı açma yetkisi finance komutunda denetlenir (finance.invoice.create).
    access: R_READ,
    validate: readId,
    async handle(input, ctx) {
      const r = await loadReturn(deps, ctx, input.id, true)
      if (!deps.modules.has('finance')) throw new DomainError('Finans modülü kurulu değil; iade faturası açılamaz.')
      assertStatus(['confirmed'], r.status, 'Yalnızca onaylı iadeden iade faturası açılır.')
      if (r.refund_method !== 'credit_note')
        throw new DomainError('İade şekli "Yerine ürün gönderimi" olan iadeden iade faturası açılmaz.')
      // Aynı siparişin iadeleri sırayla faturalanır; toplamlar kilit altında okunur.
      const order = await deps.t.orders.lockForUpdate({ id: r.order_id })
      if (!order) throw new NotFoundError('Sipariş bulunamadı.')
      const result = await deps.finance.draftReturnInvoices({
        ...(await invoiceRequest(deps, r)),
        notes: `İade: ${r.number}, sipariş: ${order.number}`,
      })
      if (result.created) await ctx.activity.note(RETURN_RESOURCE, r.id, 'İadeden satış iade faturası taslağı açıldı.')
      return result
    },
  }
  return [invoice]
}
