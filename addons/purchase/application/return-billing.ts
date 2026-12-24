/**
 * İadeden alış iade faturası (Modül Kitapçığı 15.6 iş kuralı 8): onaylı iadenin miktarı finance'ta
 * siparişin kesinleşmiş alış faturalarına dağıtılır ve fatura başına bir iade taslağı açılır. İadenin
 * açık taslağı varken yenisi açılmaz.
 */
import { DomainError, NotFoundError } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { BillPurchaseReturn, GetPurchaseReturnBilling, type PurchaseReturnBillingDto } from '../contracts/index.ts'
import { qty, qtyText } from '../domain/purchase.ts'
import type { PurchaseDeps } from './deps.ts'
import { assertStatus, loadOrder } from './orders.ts'
import type { ReturnInvoiceRequest } from './ports/catalog.ts'
import { RETURN_RESOURCE, R_READ, lockReturn } from './returns.ts'
import type { ReturnRow } from './rows.ts'

/** Miktarlar sipariş satırı başına toplanır; toplam, siparişin bütün onaylı iadeleridir. */
async function invoiceRequest(deps: PurchaseDeps, r: ReturnRow): Promise<ReturnInvoiceRequest> {
  const own = new Map<string, { qty: string; uomCode: string }>()
  const total = new Map<string, string>()
  const sum = (a: string | undefined, b: string) => qtyText(qty(a ?? '0').add(qty(b)))
  for (const other of await deps.t.returns.find({ order_id: r.order_id, status: 'confirmed' }))
    for (const l of await deps.t.returnLines.find({ return_id: other.id }, { orderBy: [['sequence', 'asc']] })) {
      total.set(l.order_line_id, sum(total.get(l.order_line_id), l.qty))
      if (other.id === r.id)
        own.set(l.order_line_id, { qty: sum(own.get(l.order_line_id)?.qty, l.qty), uomCode: l.uom_code })
    }
  return {
    returnId: r.id,
    orderId: r.order_id,
    lines: [...own].map(([lineId, l]) => ({ lineId, ...l, returnedQty: total.get(lineId)! })),
  }
}

export function returnBillingQueryHandlers(deps: PurchaseDeps) {
  const get: QueryHandlerRegistration<{ id: string }, PurchaseReturnBillingDto> = {
    query: GetPurchaseReturnBilling,
    access: R_READ,
    async handle(input, ctx) {
      const r = await deps.t.returns.findOne({ id: input.id })
      if (!r) throw new NotFoundError('Satın alma iadesi bulunamadı.')
      await loadOrder(deps, ctx, r.order_id) // kayıt kuralı siparişten gelir
      if (r.status !== 'confirmed' || !deps.modules.has('finance') || !(await ctx.can('finance.vendor-bill.read')))
        return { canInvoice: false, invoices: [] }
      const found = await deps.bills.returnInvoices(await invoiceRequest(deps, r))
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
      if (!deps.modules.has('finance')) throw new DomainError('Finans modülü kurulu değil; iade faturası açılamaz.')
      assertStatus(['confirmed'], r.status, 'Yalnızca onaylı iadeden iade faturası açılır.')
      // Aynı siparişin iadeleri sırayla faturalanır; toplamlar kilit altında okunur.
      const order = await loadOrder(deps, ctx, r.order_id, true)
      const result = await deps.bills.draftReturnInvoices({
        ...(await invoiceRequest(deps, r)),
        notes: `İade: ${r.number}, sipariş: ${order.number}`,
      })
      if (result.created) await ctx.activity.note(RETURN_RESOURCE, r.id, 'İadeden alış iade faturası taslağı açıldı.')
      return result
    },
  }
  return [bill]
}
