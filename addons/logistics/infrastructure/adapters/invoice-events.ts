/** finance olaylarının nakliyeye çevrilmesi ve fatura ekranındaki nakliye paneli (Bölüm 4.4: yalnızca adapters/ içinden). */
import { Money, amountText } from '@atlas/kernel'
import type { ExtensionRegistry } from '@atlas/sdk'
import { InvoicePanel, parseInvoicePostedV1 } from '@atlas/addon-finance/contracts'
import { GetInvoiceWork } from '../../contracts/index.ts'
import type { InboundTripInvoice } from '../../application/trip-bills.ts'
import { CURRENCY } from '../../domain/profit.ts'

export { InvoiceCancelledV1, InvoiceDraftDeletedV1, InvoicePostedV1, parseInvoiceCancelledV1, parseInvoiceDraftDeletedV1 } from '@atlas/addon-finance/contracts'

const RATE_SCALE = 1_000_000

/** Alış ve alış iade faturası dışındakiler nakliyeyi ilgilendirmez. */
export function toInboundTripInvoice(payload: unknown): InboundTripInvoice | undefined {
  const p = parseInvoicePostedV1(payload)
  if (p.type !== 'purchase' && p.type !== 'purchase_return') return undefined
  const net = p.lines.reduce((sum, l) => sum.add(Money.parse(l.netAmount, p.currencyCode)), Money.zero(p.currencyCode))
  const local = p.currencyCode === CURRENCY ? net : Money.parse(net.toDecimalString(), CURRENCY).multiply({ numerator: Math.round(Number(p.rate) * RATE_SCALE), denominator: RATE_SCALE })
  return {
    invoiceId: p.invoiceId,
    kind: p.type,
    number: p.supplierInvoiceNo || p.invoiceNo,
    net: local.toDecimalString(),
    tripId: p.source?.type === 'logistics.trip' ? p.source.id : null,
    returnOf: p.returnOfInvoiceId,
  }
}

const money = (v: string | null) => (v === null ? '' : amountText(v))

/** Finans ve muhasebe, faturanın hangi sefere ya da işe ait olduğunu fatura ekranında görür. */
export function registerInvoiceWorkPanel(extensions: ExtensionRegistry): void {
  extensions.panel(InvoicePanel, {
    id: 'logistics-invoice-work',
    title: 'Nakliye',
    template: 'logistics::trips/_invoice',
    permission: 'logistics.trip.read',
    async load({ invoiceId }, ctx) {
      const rows = await ctx.queries.ask(GetInvoiceWork, { invoiceId })
      return rows.length ? { rows: rows.map((r) => ({ ...r, href: `/logistics/${r.kind}s/${r.id}`, agreed: money(r.agreed), amount: money(r.amount) })) } : undefined
    },
  })
}
