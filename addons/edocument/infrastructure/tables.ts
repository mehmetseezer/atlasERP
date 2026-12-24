import type { RegisterContext } from '@atlas/sdk'
import type { EDocumentTables } from '../application/tables.ts'
import type {
  ContentRow,
  DocumentRow,
  ProviderRow,
  SeriesRow,
  SettingsRow,
  StatusLogRow,
  TaxpayerRow,
} from '../application/rows.ts'
// atlas:row-imports

export function edocumentTables(data: RegisterContext['data']): EDocumentTables {
  return {
    documents: data.table<DocumentRow>('edocument_documents'),
    contents: data.table<ContentRow>('edocument_contents'),
    log: data.table<StatusLogRow>('edocument_status_log'),
    series: data.table<SeriesRow>('edocument_series'),
    taxpayers: data.table<TaxpayerRow>('edocument_taxpayers'),
    providers: data.table<ProviderRow>('edocument_providers'),
    settings: data.table<SettingsRow>('edocument_settings'),
    // atlas:tables
  }
}
