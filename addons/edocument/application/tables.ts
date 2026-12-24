/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type { ScopedTable } from '@atlas/sdk'
import type { ContentRow, DocumentRow, ProviderRow, SeriesRow, SettingsRow, StatusLogRow, TaxpayerRow } from './rows.ts'
// atlas:row-imports

export interface EDocumentTables {
  documents: ScopedTable<DocumentRow>
  contents: ScopedTable<ContentRow>
  log: ScopedTable<StatusLogRow>
  series: ScopedTable<SeriesRow>
  taxpayers: ScopedTable<TaxpayerRow>
  providers: ScopedTable<ProviderRow>
  settings: ScopedTable<SettingsRow>
  // atlas:table-types
}
