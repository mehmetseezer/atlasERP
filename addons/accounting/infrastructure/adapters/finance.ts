/**
 * finance sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden): dönem kontrolü (finance iş kuralı 14),
 * fatura ekranında muhasebe kaydı paneli ve olayların çözülmesi.
 */
import { AuthorizationError, __ } from '@atlas/kernel'
import { allow, deny, type EventDefinition, type ExtensionRegistry, type QueryBus } from '@atlas/sdk'
import {
  BankTransferCancelledV1,
  BankTransferPostedV1,
  CanPostOnDate,
  CashEntryCancelledV1,
  CashEntryPostedV1,
  FxDifferenceCancelledV1,
  FxDifferencePostedV1,
  FxRevaluationCancelledV1,
  FxRevaluationPostedV1,
  GetVatReport,
  InstrumentSlipCancelledV1,
  InstrumentSlipPostedV1,
  InvoiceCancelledV1,
  InvoicePanel,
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
  parseInvoicePostedV1,
  parsePaymentCancelledV1,
  parsePaymentPostedV1,
} from '@atlas/addon-finance/contracts'
import { IsPeriodOpen } from '../../contracts/index.ts'
import type { VatDocuments } from '../../application/ports/vat-documents.ts'
import type { SourceEventDocument } from '../../application/ports/source-documents.ts'
import { sourceEntries, type PanelView } from './panels.ts'
import type { SourceEventReader } from './reader.ts'

export function financeVatDocuments(bus: () => QueryBus): VatDocuments {
  return {
    async list(from, to) {
      try {
        return (await bus().ask(GetVatReport, { from, to })).documents
      } catch (error) {
        if (error instanceof AuthorizationError)
          throw new AuthorizationError(__('KDV hazırlığı için rolünüzde finans raporlarını görüntüleme (finance.report.read) izni de olmalı.'), { cause: error })
        throw error
      }
    },
  }
}

export function registerFinancePeriodCheck(extensions: ExtensionRegistry): void {
  extensions.decide(CanPostOnDate, async ({ date }, ctx) => {
    const check = await ctx.queries.ask(IsPeriodOpen, { date, module: 'finance' })
    return check.open ? allow : deny(check.reason)
  })
}

/** Kesinleşmemiş faturada panel görünmez. `view`: panel şablonunun verisi (presentation). */
export function registerInvoicePanel(extensions: ExtensionRegistry, view: PanelView): void {
  extensions.panel(InvoicePanel, {
    id: 'invoice-entries',
    title: 'Muhasebe kaydı',
    template: 'accounting::panels/entries',
    permission: 'accounting.entry.read',
    async load({ invoiceId, status }, ctx) {
      if (status !== 'posted' && status !== 'cancelled') return undefined
      const source = { module: 'finance', type: 'invoice', id: invoiceId }
      const { entries, events } = await sourceEntries(ctx.queries, source)
      return view(entries, events)
    },
  })
}

type Reader = (payload: unknown) => SourceEventDocument

const cashEntry: Reader = (raw) => {
  const payload = parseCashEntryPostedV1(raw)
  const { entryId: id, entryNo: no, date } = payload
  return { kind: 'cash_entry', payload, source: { type: 'cash_entry', id, no, date } }
}
const cashEntryCancelled: Reader = (raw) => {
  const { entryId: id, entryNo: no, date, reason } = parseCashEntryCancelledV1(raw)
  return { kind: 'cancelled', reason, source: { type: 'cash_entry', id, no, date } }
}

/** Değerleme ve ertesi günkü geri alma iki ayrı fiştir; kaynak türleri ayrıdır. */
const revaluationType = (reversal: boolean) => (reversal ? 'fx_revaluation_reversal' : 'fx_revaluation')

/** Dinlenen finans olayları */
export const FINANCE_READERS: readonly SourceEventReader[] = [
  [
    InvoicePostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseInvoicePostedV1(raw)
      const { invoiceId: id, invoiceNo: no, invoiceDate: date } = payload
      return { kind: 'invoice', payload, source: { type: 'invoice', id, no, date } }
    },
  ],
  [
    InvoiceCancelledV1 as EventDefinition<unknown>,
    (raw) => {
      const { invoiceId: id, invoiceNo: no, date, reason } = parseInvoiceCancelledV1(raw)
      return { kind: 'cancelled', reason, source: { type: 'invoice', id, no, date: date ?? '' } }
    },
  ],
  [
    PaymentPostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parsePaymentPostedV1(raw)
      const { paymentId: id, paymentNo: no, date } = payload
      return { kind: 'payment', payload, source: { type: 'payment', id, no, date } }
    },
  ],
  [
    PaymentCancelledV1 as EventDefinition<unknown>,
    (raw) => {
      const { paymentId: id, paymentNo: no, date, reason } = parsePaymentCancelledV1(raw)
      return { kind: 'cancelled', reason, source: { type: 'payment', id, no, date } }
    },
  ],
  [CashEntryPostedV1 as EventDefinition<unknown>, cashEntry],
  [CashEntryCancelledV1 as EventDefinition<unknown>, cashEntryCancelled],
  [BankTransferPostedV1 as EventDefinition<unknown>, cashEntry],
  [BankTransferCancelledV1 as EventDefinition<unknown>, cashEntryCancelled],
  [
    InstrumentSlipPostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseInstrumentSlipPostedV1(raw)
      const { slipId: id, slipNo: no, date } = payload
      return { kind: 'instrument_slip', payload, source: { type: 'instrument_slip', id, no, date } }
    },
  ],
  [
    InstrumentSlipCancelledV1 as EventDefinition<unknown>,
    (raw) => {
      const { slipId: id, slipNo: no, date, reason } = parseInstrumentSlipCancelledV1(raw)
      return { kind: 'cancelled', reason, source: { type: 'instrument_slip', id, no, date } }
    },
  ],
  [
    FxDifferencePostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseFxDifferencePostedV1(raw)
      const { differenceId: id, differenceNo: no, date } = payload
      return { kind: 'fx_difference', payload, source: { type: 'fx_difference', id, no, date } }
    },
  ],
  [
    FxDifferenceCancelledV1 as EventDefinition<unknown>,
    (raw) => {
      const { differenceId: id, differenceNo: no, date, reason } = parseFxDifferenceCancelledV1(raw)
      return { kind: 'cancelled', reason, source: { type: 'fx_difference', id, no, date } }
    },
  ],
  [
    FxRevaluationPostedV1 as EventDefinition<unknown>,
    (raw) => {
      const payload = parseFxRevaluationPostedV1(raw)
      const { revaluationId: id, revaluationNo: no, date } = payload
      return { kind: 'fx_revaluation', payload, source: { type: revaluationType(payload.reversal), id, no, date } }
    },
  ],
  [
    FxRevaluationCancelledV1 as EventDefinition<unknown>,
    (raw) => {
      const { revaluationId: id, revaluationNo: no, date, reason, reversal } = parseFxRevaluationCancelledV1(raw)
      return { kind: 'cancelled', reason, source: { type: revaluationType(reversal), id, no, date } }
    },
  ],
]
