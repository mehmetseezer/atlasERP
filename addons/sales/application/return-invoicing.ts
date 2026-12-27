/**
 * İadeden iade faturası (Modül Kitapçığı sales, iş kuralı 10): onaylı iadenin miktarı finance'ta
 * siparişin kesinleşmiş faturalarına dağıtılır ve fatura başına bir iade taslağı açılır. İadenin açık
 * taslağı varken yenisi açılmaz. İade şekli "yerine ürün gönderimi" olan iade faturalanmaz.
 */
import { DomainError, NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetSalesReturnInvoicing, InvoiceSalesReturn, type SalesReturnInvoicingDto } from '../contracts/index.ts'
import { creditableQty, effectiveInvoicePolicy, qty, qtyText } from '../domain/fulfilment.ts'
import type { SalesDeps } from './deps.ts'
import { creditReturns } from './fulfilment.ts'
import { assertStatus } from './documents.ts'
import type { ReturnInvoiceRequest } from './ports/catalog.ts'
import { RETURN_RESOURCE, R_READ, loadReturn } from './returns.ts'
import type { ReturnRow } from './rows.ts'

/**
 * Miktarlar sipariş satırı başına toplanır. `returnedQty` iade faturası gereken toplamdır: faturalanmadan
 * geri gelen mal zaten faturalanmayacağı için iade faturasına girmez.
 */
async function invoiceRequest(deps: SalesDeps, r: ReturnRow): Promise<ReturnInvoiceRequest> {
  const own = new Map<string, { qty: string; uomCode: string }>()
  for (const l of await deps.t.returnLines.find({ return_id: r.id }, { orderBy: [['sequence', 'asc']] }))
    own.set(l.order_line_id, {
      qty: qtyText(qty(own.get(l.order_line_id)?.qty ?? '0').add(qty(l.qty))),
      uomCode: l.uom_code ?? '',
    })
  const order = await deps.t.orders.findOne({ id: r.order_id })
  if (!order) throw new NotFoundError(__('Sipariş bulunamadı.'))
  const total = await creditReturns(deps, order.id)
  const lines = new Map((await deps.t.orderLines.find({ document_id: order.id })).map((l) => [l.id, l]))
  const policy = effectiveInvoicePolicy(order.status, order.invoice_policy)
  return {
    returnId: r.id,
    orderId: r.order_id,
    lines: [...own].map(([lineId, l]) => {
      const ol = lines.get(lineId)!
      const line = { qty: ol.qty, qtyDelivered: ol.qty_delivered, qtyInvoiced: ol.qty_invoiced }
      return { lineId, ...l, returnedQty: creditableQty(line, total.get(lineId) ?? '0', policy) }
    }),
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
      if (!deps.modules.has('finance')) throw new DomainError(__('Finans modülü kurulu değil; iade faturası açılamaz.'))
      assertStatus(['confirmed'], r.status, __('Yalnızca onaylı iadeden iade faturası açılır.'))
      if (r.refund_method !== 'credit_note')
        throw new DomainError(__('İade şekli "Yerine ürün gönderimi" olan iadeden iade faturası açılmaz.'))
      // Aynı siparişin iadeleri sırayla faturalanır; toplamlar kilit altında okunur.
      const order = await deps.t.orders.lockForUpdate({ id: r.order_id })
      if (!order) throw new NotFoundError(__('Sipariş bulunamadı.'))
      const request = await invoiceRequest(deps, r)
      if (
        request.lines.every((l) => qty(l.returnedQty).isZero()) &&
        !(await deps.finance.returnInvoices(request)).invoices.length
      )
        throw new DomainError(
          __('İade edilen mal faturalanmamış; iade faturası gerekmez. Miktar siparişin faturalanacak miktarından düşülür.')
        )
      const result = await deps.finance.draftReturnInvoices({
        ...request,
        notes: sourceText('İade: {number}, sipariş: {number2}', { number: r.number, number2: order.number }),
      })
      if (result.created) await ctx.activity.note(RETURN_RESOURCE, r.id, sourceText('İadeden satış iade faturası taslağı açıldı.'))
      return result
    },
  }
  return [invoice]
}
