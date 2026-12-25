/** Dinlenen olayın çözülmüş hâli: fişi oluşturulacak belge ya da asıl belgenin iptali. */
import type { CashEntryDocument, InstrumentSlipDocument, InvoiceDocument, PaymentDocument } from './finance-events.ts'
import type { PayrollPeriodDocument } from './payroll-events.ts'

export interface SourceDocument {
  readonly type: 'invoice' | 'payment' | 'cash_entry' | 'instrument_slip' | 'payroll_period'
  readonly id: string
  readonly no: string
  /** İptalde ters kaydın tarihi; olayda yoksa boş */
  readonly date: string
}

export type SourceEventDocument = { readonly source: SourceDocument } & (
  | { readonly kind: 'invoice'; readonly payload: InvoiceDocument }
  | { readonly kind: 'payment'; readonly payload: PaymentDocument }
  | { readonly kind: 'cash_entry'; readonly payload: CashEntryDocument }
  | { readonly kind: 'instrument_slip'; readonly payload: InstrumentSlipDocument }
  | { readonly kind: 'payroll'; readonly payload: PayrollPeriodDocument }
  | { readonly kind: 'cancelled'; readonly reason: string }
)

/** Olay içeriğini çözer; biçimi bozuksa hata verir. */
export type ReadSourceEvent = (eventType: string, payload: unknown) => SourceEventDocument

/** `finance.invoice-posted.v1` → `finance` */
export const sourceModule = (eventType: string): string => eventType.slice(0, eventType.indexOf('.'))
