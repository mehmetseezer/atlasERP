/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type { ScopedTable } from '@atlas/sdk'
import type { ContentRow, DocumentRow, InboxContentRow, InboxRow, ItemMatchRow, ProviderRow, RetailSaleRow, SeriesRow, SettingsRow, StatusLogRow, TaxpayerRow } from './rows.ts'
// atlas:row-imports

export interface EDocumentTables {
  documents: ScopedTable<DocumentRow>
  contents: ScopedTable<ContentRow>
  retailSales: ScopedTable<RetailSaleRow>
  log: ScopedTable<StatusLogRow>
  series: ScopedTable<SeriesRow>
  taxpayers: ScopedTable<TaxpayerRow>
  providers: ScopedTable<ProviderRow>
  settings: ScopedTable<SettingsRow>
  inbox: ScopedTable<InboxRow>
  inboxContents: ScopedTable<InboxContentRow>
  itemMatches: ScopedTable<ItemMatchRow>
  // atlas:table-types
}
