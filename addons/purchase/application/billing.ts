/**
 * Siparişten alış faturası (Modül Kitapçığı 15.3, 15.6 iş kuralı 6): faturalanabilir miktardan
 * finance'ta taslak açılır; tedarikçi fatura numarası orada girilir. Faturalanan miktar fatura
 * kesinleşince finance olayıyla yazılır; bu yüzden siparişin kesinleşmemiş faturası varken ikinci
 * taslak açılmaz, kullanıcı ona götürülür.
 */
import { ConflictError, DomainError, __, sourceText } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import { BillPurchaseOrder, GetPurchaseOrderBilling, type PurchaseOrderBillingDto } from '../contracts/index.ts'
import { billableQty } from '../domain/purchase.ts'
import { ORDER_RESOURCE, O_READ, type PurchaseDeps } from './deps.ts'
import { assertStatus, loadOrder, orderLines, type OrderHooks } from './orders.ts'
import type { SourceInvoiceRef } from './ports/catalog.ts'
import type { OrderLineRow, OrderRow } from './rows.ts'

export const BILLABLE: ReadonlyArray<OrderRow['status']> = ['confirmed', 'done']

export const isOpen = (i: SourceInvoiceRef) => i.status === 'draft' || i.status === 'pending_approval'

/** Faturalanabilir miktarı olan satırlar. */
export const billableLines = (o: OrderRow, lines: readonly OrderLineRow[]) =>
  lines
    .map((line) => ({
      line,
      qty: billableQty(o.status, o.bill_policy, {
        qtyOrdered: line.qty_ordered,
        qtyReceived: line.qty_received,
        qtyBilled: line.qty_billed,
        qtyWaived: line.qty_waived,
      }),
    }))
    .filter((l) => l.qty !== '0')

/**
 * Faturası açılmış sipariş iptal edilemez (15.5): taslak da sayılır, yoksa iptal edilmiş siparişin
 * faturası kesinleşebilir. Alış faturalarını göremeyen kullanıcıda denetlenemez.
 */
export function billingHooks(): Pick<OrderHooks, 'cancelled'> {
  return {
    async cancelled(deps, ctx, o) {
      if (!BILLABLE.includes(o.status) || !(await canSeeBills(deps, ctx))) return
      if ((await deps.bills.billsOf(o.id)).some(isOpen))
        throw new DomainError(__('Siparişin kesinleşmemiş alış faturası var; önce o taslağı silin.'))
    },
  }
}

export const canSeeBills = async (deps: PurchaseDeps, ctx: Pick<HandlerContext, 'can'>) =>
  deps.modules.has('finance') && (await ctx.can('finance.vendor-bill.read'))

export function billingQueryHandlers(deps: PurchaseDeps) {
  const get: QueryHandlerRegistration<{ id: string }, PurchaseOrderBillingDto> = {
    query: GetPurchaseOrderBilling,
    access: O_READ,
    async handle(input, ctx) {
      const none = { canBill: false, openBillId: null }
      const o = await loadOrder(deps, ctx, input.id)
      if (!BILLABLE.includes(o.status) || !(await canSeeBills(deps, ctx))) return none
      const open = (await deps.bills.billsOf(o.id)).find(isOpen)
      if (open) return { canBill: false, openBillId: open.id }
      if (!(await ctx.can('finance.vendor-bill.create'))) return none
      return { canBill: billableLines(o, await orderLines(deps, o.id)).length > 0, openBillId: null }
    },
  }
  return [get]
}

export function billingCommandHandlers(deps: PurchaseDeps) {
  const bill: CommandHandlerRegistration<{ id: string; version: number }, { invoiceId: string; created: boolean }> = {
    command: BillPurchaseOrder,
    // Taslağı açma yetkisi finance komutunda denetlenir (finance.vendor-bill.create).
    access: O_READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const o = await loadOrder(deps, ctx, input.id, true)
      if (!deps.modules.has('finance')) throw new DomainError(__('Finans modülü kurulu değil; alış faturası açılamaz.'))
      assertStatus(BILLABLE, o.status, __('Yalnızca onaylı siparişten alış faturası açılabilir.'))
      const bills = await deps.bills.billsOf(o.id)
      const open = bills.find(isOpen)
      if (open) return { invoiceId: open.id, created: false }
      // Çift tıklamada ikinci istek yukarıda taslağı bulur; sürüm yalnızca yeni taslakta denetlenir.
      if (o.version !== input.version)
        throw new ConflictError(__('Sipariş siz ekrandayken değişti; sayfayı yenileyip yeniden deneyin.'))
      // Kesinleşen faturanın olayı henüz işlenmediyse faturalanan miktar eskidir.
      const recorded = new Set((await deps.t.moves.find({ order_id: o.id, kind: 'bill' })).map((m) => m.source_id))
      for (const i of bills)
        if (i.status === 'posted' && !recorded.has(i.id) && (await deps.bills.billQtys(i.id, o.id)).length)
          throw new ConflictError(__('{number} faturası siparişe henüz işlenmedi; birazdan yeniden deneyin.', { number: i.number }))
      const lines = billableLines(o, await orderLines(deps, o.id))
      if (!lines.length)
        throw new DomainError(
          o.bill_policy === 'received'
            ? __('Faturalanacak miktar yok: kabul edilen miktarın tamamı faturalanmış ya da iade edilmiş, ya da henüz mal kabulü yapılmamış.')
            : __('Faturalanacak miktar yok: sipariş miktarının tamamı faturalanmış ya da iade edilmiş.')
        )
      const { id: invoiceId } = await deps.bills.draftBill({
        orderId: o.id,
        partnerId: o.supplier_id,
        currencyCode: o.currency_code,
        paymentTermId: o.payment_term_id,
        notes: sourceText('Sipariş: {number}', { number: o.number }),
        // Aynı anda en çok bir açık taslak olur ve yalnızca o silinebilir: sıra numarası tekildir.
        idempotencyKey: `purchase.order:${o.id}:${bills.length + 1}`,
        lines: lines.map(({ line: l, qty }) => ({
          lineId: l.id,
          variantId: l.variant_id,
          description: l.description,
          qty,
          uomCode: l.uom_code,
          unitPrice: l.unit_price,
          discount: l.discount || '0',
          taxIds: l.tax_ids.split(',').filter(Boolean),
          withholdingCode: l.withholding_code,
        })),
      })
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Siparişten alış faturası taslağı açıldı.'))
      return { invoiceId, created: true }
    },
  }
  return [bill]
}
