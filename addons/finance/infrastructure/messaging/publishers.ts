import type { PublisherRegistry } from '@atlas/sdk'
import {
  BankTransferCancelledV1,
  BankTransferPostedV1,
  CashEntryCancelledV1,
  CashEntryPostedV1,
  FxDifferenceCancelledV1,
  FxDifferencePostedV1,
  FxRevaluationCancelledV1,
  FxRevaluationPostedV1,
  InstrumentSlipCancelledV1,
  InstrumentSlipPostedV1,
  InvoiceCancelledV1,
  InvoiceDraftDeletedV1,
  InvoicePostedV1,
  PaymentCancelledV1,
  PaymentPostedV1,
  parseCashEntryCancelledV1,
  parseCashEntryPostedV1,
  parseFxDifferenceCancelledV1,
  parseFxDifferencePostedV1,
  parseFxRevaluationCancelledV1,
  parseFxRevaluationPostedV1,
  parseInstrumentSlipCancelledV1,
  parseInstrumentSlipPostedV1,
  parseInvoiceCancelledV1,
  parseInvoiceDraftDeletedV1,
  parseInvoicePostedV1,
  parsePaymentCancelledV1,
  parsePaymentPostedV1,
} from '../../contracts/index.ts'

export function registerPublishers(publish: PublisherRegistry): void {
  publish.register({ event: InvoicePostedV1, validate: parseInvoicePostedV1 })
  publish.register({ event: InvoiceCancelledV1, validate: parseInvoiceCancelledV1 })
  publish.register({ event: InvoiceDraftDeletedV1, validate: parseInvoiceDraftDeletedV1 })
  publish.register({ event: PaymentPostedV1, validate: parsePaymentPostedV1 })
  publish.register({ event: PaymentCancelledV1, validate: parsePaymentCancelledV1 })
  publish.register({ event: CashEntryPostedV1, validate: parseCashEntryPostedV1 })
  publish.register({ event: CashEntryCancelledV1, validate: parseCashEntryCancelledV1 })
  publish.register({ event: BankTransferPostedV1, validate: parseCashEntryPostedV1 })
  publish.register({ event: BankTransferCancelledV1, validate: parseCashEntryCancelledV1 })
  publish.register({ event: InstrumentSlipPostedV1, validate: parseInstrumentSlipPostedV1 })
  publish.register({ event: InstrumentSlipCancelledV1, validate: parseInstrumentSlipCancelledV1 })
  publish.register({ event: FxDifferencePostedV1, validate: parseFxDifferencePostedV1 })
  publish.register({ event: FxDifferenceCancelledV1, validate: parseFxDifferenceCancelledV1 })
  publish.register({ event: FxRevaluationPostedV1, validate: parseFxRevaluationPostedV1 })
  publish.register({ event: FxRevaluationCancelledV1, validate: parseFxRevaluationCancelledV1 })
}
