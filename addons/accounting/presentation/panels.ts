/** Kaynak belge ekranlarındaki "Muhasebe kaydı" panelinin verisi. */
import { __ } from '@atlas/kernel'
import type { JournalEntryDetailDto, PostingEventDto } from '../contracts/index.ts'
import { dmy, trMoney } from './http/form-errors.ts'
import { ENTRY_STATUS, EVENT_TYPE, POSTING_STATUS } from './http/labels.ts'

const amount = (v: string) => (Number(v) ? trMoney(v) : '')

export const entryPanel = (entries: readonly JournalEntryDetailDto[], events: readonly PostingEventDto[]) => ({
  // Panel bağlamında adres üretici yoktur; yollar modülün kendi rotalarıdır.
  entries: entries.map((e) => ({
    number: e.number,
    date: dmy(e.date),
    description: e.description,
    href: `/accounting/entries/${e.id}`,
    badge: e.reversalOf ? { text: __('Ters kayıt'), variant: 'neutral' } : ENTRY_STATUS[e.status],
    lines: e.lines.map((l) => ({
      account: l.accountCode,
      name: l.accountName,
      partner: l.partnerName,
      debit: amount(l.debit),
      credit: amount(l.credit),
    })),
  })),
  problems: events
    .filter((e) => e.status !== 'posted')
    .map((e) => ({
      event: EVENT_TYPE[e.eventType] ?? e.eventType,
      error: e.error,
      href: `/accounting/posting-events/${e.id}`,
      badge: POSTING_STATUS[e.status],
    })),
})
