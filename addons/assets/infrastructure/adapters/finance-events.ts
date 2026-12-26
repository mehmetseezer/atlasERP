/**
 * Alış faturasından bekleyen edinim (Modül Kitapçığı assets, iş kuralı 8): `account_role = asset` satırı düşer.
 * İade ve satış faturaları alınmaz. Aynı olay ikinci kez işlenmez (Core inbox); satır ayrıca veritabanında tektir.
 */
import { convertMoney, Money } from '@atlas/kernel'
import type { SubscriberRegistry } from '@atlas/sdk'
import { InvoiceCancelledV1, InvoicePostedV1, parseInvoiceCancelledV1, parseInvoicePostedV1 } from '@atlas/addon-finance/contracts'
import { CancelInvoiceAcquisitions, CreatePendingAcquisition } from '../../contracts/index.ts'
import { CURRENCY } from '../../domain/depreciation.ts'

export function registerFinanceEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'assets.pending-acquisition-invoice-posted',
    event: InvoicePostedV1,
    async handle({ payload }, ctx) {
      const e = parseInvoicePostedV1(payload)
      if (e.type !== 'purchase') return
      for (const line of e.lines) {
        if (line.accountRole !== 'asset') continue
        const net = Money.parse(line.netAmount, e.currencyCode)
        await ctx.commands.dispatch(CreatePendingAcquisition, {
          invoiceNo: e.supplierInvoiceNo || e.invoiceNo,
          invoiceDate: e.invoiceDate,
          vendorBillId: e.invoiceId,
          invoiceLineId: line.lineId,
          description: (line.description || 'Açıklamasız satır').slice(0, 200),
          qty: line.qty,
          amount: (e.currencyCode === CURRENCY ? net : convertMoney(net, e.rate, CURRENCY)).toDecimalString(),
        })
      }
    },
  })
  subscribe.register({
    name: 'assets.pending-acquisition-invoice-cancelled',
    event: InvoiceCancelledV1,
    async handle({ payload }, ctx) {
      const e = parseInvoiceCancelledV1(payload)
      if (e.type === 'purchase') await ctx.commands.dispatch(CancelInvoiceAcquisitions, { vendorBillId: e.invoiceId, invoiceNo: e.invoiceNo })
    },
  })
}
