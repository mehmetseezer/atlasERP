/**
 * finance sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden): dönem kontrolü (finance iş kuralı 14),
 * fatura ekranında muhasebe kaydı paneli ve olayların çözülmesi.
 */
import { allow, deny, type EventDefinition, type ExtensionRegistry } from '@atlas/sdk'
import {
  BankTransferCancelledV1,
  BankTransferPostedV1,
  CanPostOnDate,
  CashEntryCancelledV1,
  CashEntryPostedV1,
  InstrumentSlipCancelledV1,
  InstrumentSlipPostedV1,
  InvoiceCancelledV1,
  InvoicePanel,
  InvoicePostedV1,
  PaymentCancelledV1,
  PaymentPostedV1,
  parseCashEntryCancelledV1,
  parseCashEntryPostedV1,
  parseInstrumentSlipCancelledV1,
  parseInstrumentSlipPostedV1,
  parseInvoiceCancelledV1,
  parseInvoicePostedV1,
  parsePaymentCancelledV1,
  parsePaymentPostedV1,
} from '@atlas/addon-finance/contracts'
import {
  GetEntriesBySource,
  IsPeriodOpen,
  ListPostingEvents,
  type JournalEntryDetailDto,
  type PostingEventDto,
} from '../../contracts/index.ts'
import type { FinanceDocument, ReadFinanceEvent } from '../../application/ports/finance-events.ts'

export function registerFinancePeriodCheck(extensions: ExtensionRegistry): void {
  extensions.decide(CanPostOnDate, async ({ date }, ctx) => {
    const check = await ctx.queries.ask(IsPeriodOpen, { date, module: 'finance' })
    return check.open ? allow : deny(check.reason)
  })
}

type PanelView = (
  entries: readonly JournalEntryDetailDto[],
  events: readonly PostingEventDto[]
) => Readonly<Record<string, unknown>>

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
      const [entries, events] = await Promise.all([
        ctx.queries.ask(GetEntriesBySource, source),
        ctx.queries.ask(ListPostingEvents, { source }),
      ])
      return view(entries, events)
    },
  })
}

type Reader = (payload: unknown) => FinanceDocument

const cashEntry: Reader = (raw) => {
  const payload = parseCashEntryPostedV1(raw)
  const { entryId: id, entryNo: no, date } = payload
  return { kind: 'cash_entry', payload, source: { type: 'cash_entry', id, no, date } }
}
const cashEntryCancelled: Reader = (raw) => {
  const { entryId: id, entryNo: no, date, reason } = parseCashEntryCancelledV1(raw)
  return { kind: 'cancelled', reason, source: { type: 'cash_entry', id, no, date } }
}

const READERS: ReadonlyArray<readonly [EventDefinition<unknown>, Reader]> = [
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
]

/** Dinlenen finans olayları */
export const FINANCE_EVENTS = READERS.map(([event]) => event)

export const readFinanceEvent: ReadFinanceEvent = (eventType, payload) => {
  const reader = READERS.find(([event]) => event.name === eventType)?.[1]
  if (!reader) throw new Error(`dinlenmeyen olay: ${eventType}`)
  return reader(payload)
}
