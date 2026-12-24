/**
 * Siparişten fatura (Modül Kitapçığı sales, iş kuralı 8): faturalanabilir miktardan finance'ta
 * taslak açılır. Faturalanan miktar fatura kesinleşince finance olayıyla yazılır; bu yüzden siparişin
 * kesinleşmemiş faturası varken ikinci taslak açılmaz, kullanıcı ona götürülür.
 */
import { ConflictError, DomainError, NotFoundError } from '@atlas/kernel'
import {
  ID,
  InputReader,
  localDate,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import { GetOrderInvoicing, InvoiceSalesOrder, type OrderInvoicingDto } from '../contracts/index.ts'
import {
  effectiveInvoicePolicy,
  invoicePrice,
  invoiceableQty,
  qtyText,
  uninvoicedDeliveries,
} from '../domain/fulfilment.ts'
import { ORDER_RESOURCE, O_READ, type SalesDeps } from './deps.ts'
import { assertStatus, assertVisible } from './documents.ts'
import type { SourceInvoiceRef } from './ports/catalog.ts'
import type { OrderLineRow, OrderRow } from './rows.ts'

const INVOICEABLE = ['confirmed', 'done']

const isOpen = (i: SourceInvoiceRef) => i.status === 'draft' || i.status === 'pending_approval'

/** Faturalanabilir miktarı olan satırlar. */
const invoiceableLines = (o: OrderRow, lines: readonly OrderLineRow[]) =>
  lines.flatMap((line) => {
    if (line.type !== 'product' || line.is_optional || !line.variant_id) return []
    const q = invoiceableQty(
      { qty: line.qty, qtyDelivered: line.qty_delivered, qtyInvoiced: line.qty_invoiced, qtyWaived: line.qty_waived },
      effectiveInvoicePolicy(o.status, o.invoice_policy)
    )
    return q.isZero() ? [] : [{ line, variantId: line.variant_id, qty: qtyText(q) }]
  })

const orderLines = (deps: SalesDeps, id: string) =>
  deps.t.orderLines.find({ document_id: id }, { orderBy: [['sequence', 'asc']] })

/**
 * Faturası açılmış sipariş iptal edilemez (iş kuralı 9): taslak da sayılır, yoksa iptal edilmiş
 * siparişin faturası kesinleşebilir. Satış faturalarını göremeyen kullanıcıda denetlenemez.
 */
export async function assertNoOpenInvoice(deps: SalesDeps, ctx: Pick<HandlerContext, 'can'>, o: OrderRow) {
  if (!INVOICEABLE.includes(o.status) || !deps.modules.has('finance') || !(await ctx.can('finance.invoice.read')))
    return
  if ((await deps.finance.invoicesOf(o.id)).some(isOpen))
    throw new DomainError('Siparişin kesinleşmemiş satış faturası var; önce o taslağı silin.')
}

export function invoicingQueryHandlers(deps: SalesDeps) {
  const get: QueryHandlerRegistration<{ id: string }, OrderInvoicingDto> = {
    query: GetOrderInvoicing,
    access: O_READ,
    async handle(input, ctx) {
      const none = { canInvoice: false, openInvoiceId: null }
      const row = await deps.t.orders.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Sipariş bulunamadı.')
      const o = await assertVisible(ctx, row, 'sipariş')
      if (!INVOICEABLE.includes(o.status) || !deps.modules.has('finance') || !(await ctx.can('finance.invoice.read')))
        return none
      const open = (await deps.finance.invoicesOf(o.id)).find(isOpen)
      if (open) return { canInvoice: false, openInvoiceId: open.id }
      if (!(await ctx.can('finance.invoice.create'))) return none
      return { canInvoice: invoiceableLines(o, await orderLines(deps, o.id)).length > 0, openInvoiceId: null }
    },
  }
  return [get]
}

export function invoicingCommandHandlers(deps: SalesDeps) {
  const invoice: CommandHandlerRegistration<{ id: string; version: number }, { invoiceId: string; created: boolean }> =
    {
      command: InvoiceSalesOrder,
      // Taslağı açma yetkisi finance komutunda denetlenir (finance.invoice.create).
      access: O_READ,
      validate(input) {
        const r = new InputReader(input)
        const id = r.text('id', { required: true, pattern: ID }) ?? ''
        const version = r.int('version', { required: true, min: 1 }) ?? 0
        r.done()
        return { id, version }
      },
      async handle(input, ctx) {
        const row = await deps.t.orders.lockForUpdate({ id: input.id })
        if (!row) throw new NotFoundError('Sipariş bulunamadı.')
        const o = await assertVisible(ctx, row, 'sipariş')
        if (!deps.modules.has('finance')) throw new DomainError('Finans modülü kurulu değil; sipariş faturalanamaz.')
        assertStatus(INVOICEABLE, o.status, 'Yalnızca onaylı sipariş faturalanabilir.')
        const invoices = await deps.finance.invoicesOf(o.id)
        const open = invoices.find(isOpen)
        if (open) return { invoiceId: open.id, created: false }
        // Çift tıklamada ikinci istek yukarıda taslağı bulur; sürüm yalnızca yeni taslakta denetlenir.
        if (o.version !== input.version)
          throw new ConflictError('Sipariş siz ekrandayken değişti; sayfayı yenileyip yeniden deneyin.')
        const moves = await deps.t.moves.find({ order_id: o.id }, { orderBy: [['created_at', 'asc']] })
        // Kesinleşen faturanın olayı henüz işlenmediyse faturalanan miktar eskidir.
        const recorded = new Set(moves.filter((m) => m.kind === 'invoice').map((m) => m.source_id))
        for (const i of invoices)
          if (i.status === 'posted' && !recorded.has(i.id) && (await deps.finance.invoiceQtys(i.id, o.id)).length)
            throw new ConflictError(`${i.number} faturası siparişe henüz işlenmedi; birazdan yeniden deneyin.`)
        const lines = await orderLines(deps, o.id)
        const billable = invoiceableLines(o, lines)
        if (!billable.length)
          throw new DomainError(
            o.invoice_policy === 'delivered'
              ? 'Faturalanacak miktar yok: sevk edilen miktarın tamamı faturalanmış ya da iade edilmiş, ya da henüz sevk yapılmamış.'
              : 'Faturalanacak miktar yok: sipariş miktarının tamamı faturalanmış ya da iade edilmiş.'
          )
        const billed = new Set(billable.map((b) => b.line.id))
        const deliveries = moves
          .filter((m) => m.kind === 'delivery' && m.source_type === 'stock.delivery' && !m.is_cancelled)
          .filter((m) => billed.has(m.order_line_id))
          .map((m) => ({
            documentId: m.source_id,
            lineId: m.order_line_id,
            qty: m.qty,
            no: m.source_no,
            date: localDate(new Date(m.created_at)),
          }))
        const { id: invoiceId } = await deps.finance.draftInvoice({
          orderId: o.id,
          partnerId: o.customer_id,
          currencyCode: o.currency_code,
          paymentTermId: o.payment_term_id,
          notes: `Sipariş: ${o.number}${o.customer_po_no ? `, müşteri sipariş no: ${o.customer_po_no}` : ''}`,
          dispatchRefs: uninvoicedDeliveries(deliveries, new Map(lines.map((l) => [l.id, l.qty_invoiced]))).map(
            ({ no, date }) => ({ no, date })
          ),
          // Aynı anda en çok bir açık taslak olur ve yalnızca o silinebilir: sıra numarası tekildir.
          idempotencyKey: `sales.order:${o.id}:${invoices.length + 1}`,
          lines: billable.map(({ line: l, variantId, qty }) => ({
            lineId: l.id,
            variantId,
            description: l.description,
            qty,
            uomCode: l.uom_code ?? '',
            ...invoicePrice({
              qty: l.qty,
              unitPrice: l.unit_price,
              discounts: [l.discount1, l.discount2, l.discount3],
              includesTax: l.price_includes_tax === 1,
              subtotal: l.line_subtotal,
            }),
            taxIds: l.tax_ids.split(',').filter(Boolean),
            withholdingCode: l.withholding_code,
            exemptionCode: l.exemption_code,
          })),
        })
        await ctx.activity.note(ORDER_RESOURCE, o.id, 'Siparişten satış faturası taslağı açıldı.')
        return { invoiceId, created: true }
      },
    }
  return [invoice]
}
