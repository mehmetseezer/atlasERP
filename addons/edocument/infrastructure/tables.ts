import type { RegisterContext } from '@atlas/sdk'
import type { EDocumentTables } from '../application/tables.ts'
import type {
  ContentRow,
  DocumentRow,
  InboxContentRow,
  InboxRow,
  ItemMatchRow,
  ProviderRow,
  RetailSaleRow,
  SeriesRow,
  SettingsRow,
  StatusLogRow,
  TaxpayerRow,
} from '../application/rows.ts'
// atlas:row-imports

export function edocumentTables(data: RegisterContext['data']): EDocumentTables {
  return {
    documents: data.table<DocumentRow>('edocument_documents', { sealed: { receiver_vkn: { index: 'receiver_vkn_index' } } }),
    contents: data.table<ContentRow>('edocument_contents', { sealed: { xml: {} } }),
    retailSales: data.table<RetailSaleRow>('edocument_retail_sales', { sealed: { payload: {} } }),
    log: data.table<StatusLogRow>('edocument_status_log'),
    series: data.table<SeriesRow>('edocument_series'),
    taxpayers: data.table<TaxpayerRow>('edocument_taxpayers', { sealed: { vkn: { index: 'vkn_index' } } }),
    providers: data.table<ProviderRow>('edocument_providers'),
    settings: data.table<SettingsRow>('edocument_settings'),
    inbox: data.table<InboxRow>('edocument_inbox', { sealed: { sender_vkn: { index: 'sender_vkn_index' } } }),
    inboxContents: data.table<InboxContentRow>('edocument_inbox_contents', { sealed: { xml: {} } }),
    itemMatches: data.table<ItemMatchRow>('edocument_item_matches'),
    // atlas:tables
  }
}
