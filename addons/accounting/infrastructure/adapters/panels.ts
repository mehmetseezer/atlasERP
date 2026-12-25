/** Kaynak belge ekranlarındaki "Muhasebe kaydı" panelinin ortak okuması. */
import type { QueryBus } from '@atlas/sdk'
import {
  GetEntriesBySource,
  ListPostingEvents,
  type JournalEntryDetailDto,
  type PostingEventDto,
} from '../../contracts/index.ts'

/** Panel şablonunun verisi (presentation) */
export type PanelView = (
  entries: readonly JournalEntryDetailDto[],
  events: readonly PostingEventDto[]
) => Readonly<Record<string, unknown>>

export async function sourceEntries(queries: QueryBus, source: { module: string; type: string; id: string }) {
  const [entries, events] = await Promise.all([
    queries.ask(GetEntriesBySource, source),
    queries.ask(ListPostingEvents, { source }),
  ])
  return { entries, events }
}
