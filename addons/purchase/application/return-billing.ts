/**
 * İadeden alış iade faturası (Modül Kitapçığı 15.6 iş kuralı 8): onaylı iadenin miktarı finance'ta
 * siparişin kesinleşmiş alış faturalarına dağıtılır ve fatura başına bir iade taslağı açılır. İadenin
 * açık taslağı varken yenisi açılmaz.
 */
import { DomainError, NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { BillPurchaseReturn, GetPurchaseReturnBilling, type PurchaseReturnBillingDto } from '../contracts/index.ts'
import { creditableQty, qty, qtyText } from '../domain/purchase.ts'
import type { PurchaseDeps } from './deps.ts'
import { assertStatus, loadOrder } from './orders.ts'
import type { ReturnInvoiceRequest } from './ports/catalog.ts'
import { RETURN_RESOURCE, R_READ, lockReturn } from './returns.ts'
import type { OrderRow, ReturnRow } from './rows.ts'

/**
 * Miktarlar sipariş satırı başına toplanır. `returnedQty` iade faturası gereken toplamdır: faturası
 * gelmeden iade edilen mal zaten faturalanmayacağı için iade faturasına girmez.
 */
async function invoiceRequest(deps: PurchaseDeps, r: ReturnRow, order: OrderRow): Promise<ReturnInvoiceRequest> {
  const own = new Map<string, { qty: string; uomCode: string }>()
  for (const l of await deps.t.returnLines.find({ return_id: r.id }, { orderBy: [['sequence', 'asc']] }))
    own.set(l.order_line_id, {
      qty: qtyText(qty(own.get(l.order_line_id)?.qty ?? '0').add(qty(l.qty))),
      uomCode: l.uom_code,
    })
  const lines = new Map((await deps.t.orderLines.find({ order_id: order.id })).map((l) => [l.id, l]))
  return {
    returnId: r.id,
    orderId: r.order_id,
    lines: [...own].map(([lineId, l]) => {
      const ol = lines.get(lineId)!
      const line = { qtyOrdered: ol.qty_ordered, qtyReceived: ol.qty_received, qtyBilled: ol.qty_billed }
      return { lineId, ...l, returnedQty: creditableQty(order.status, order.bill_policy, line, ol.qty_returned) }
    }),
  }
}

export function returnBillingQueryHandlers(deps: PurchaseDeps) {
  const get: QueryHandlerRegistration<{ id: string }, PurchaseReturnBillingDto> = {
    query: GetPurchaseReturnBilling,
    access: R_READ,
    async handle(input, ctx) {
      const r = await deps.t.returns.findOne({ id: input.id })
      if (!r) throw new NotFoundError(__('Satın alma iadesi bulunamadı.'))
      const order = await loadOrder(deps, ctx, r.order_id) // kayıt kuralı siparişten gelir
      if (r.status !== 'confirmed' || !deps.modules.has('finance') || !(await ctx.can('finance.vendor-bill.read')))
        return { canInvoice: false, invoices: [] }
      const found = await deps.bills.returnInvoices(await invoiceRequest(deps, r, order))
      return {
        canInvoice: found.canCreate && (await ctx.can('finance.vendor-bill.create')),
        invoices: found.invoices,
      }
    },
  }
  return [get]
}

export function returnBillingCommandHandlers(deps: PurchaseDeps) {
  const bill: CommandHandlerRegistration<{ id: string }, { invoiceIds: readonly string[]; created: boolean }> = {
    command: BillPurchaseReturn,
    // Taslağı açma yetkisi finance komutunda denetlenir (finance.vendor-bill.create).
    access: R_READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const r = await lockReturn(deps, ctx, input.id)
      if (!deps.modules.has('finance')) throw new DomainError(__('Finans modülü kurulu değil; iade faturası açılamaz.'))
      assertStatus(['confirmed'], r.status, __('Yalnızca onaylı iadeden iade faturası açılır.'))
      // Aynı siparişin iadeleri sırayla faturalanır; toplamlar kilit altında okunur.
      const order = await loadOrder(deps, ctx, r.order_id, true)
      const request = await invoiceRequest(deps, r, order)
      if (
        request.lines.every((l) => qty(l.returnedQty).isZero()) &&
        !(await deps.bills.returnInvoices(request)).invoices.length
      )
        throw new DomainError(
          __('İade edilen malın faturası kaydedilmemiş; iade faturası gerekmez. Miktar siparişin faturalanacak miktarından düşülür.')
        )
      const result = await deps.bills.draftReturnInvoices({
        ...request,
        notes: sourceText('İade: {number}, sipariş: {number2}', { number: r.number, number2: order.number }),
      })
      if (result.created) await ctx.activity.note(RETURN_RESOURCE, r.id, sourceText('İadeden alış iade faturası taslağı açıldı.'))
      return result
    },
  }
  return [bill]
}
