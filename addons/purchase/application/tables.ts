import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type {
  AgreementLineRow,
  AgreementRow,
  BidLineRow,
  CreditRow,
  ImportCostRow,
  ImportFileRow,
  ImportLineRow,
  ReorderSuggestionRow,
  BidRow,
  MatchExceptionRow,
  RfqLineRow,
  RfqRow,
  MoveRow,
  OrderLineRow,
  OrderRow,
  RequisitionLineRow,
  RequisitionRow,
  ReturnLineRow,
  ReturnRow,
  SettingsRow,
  SubcontractRow,
  SupplierPriceRow,
  SupplierScoreRow,
} from './rows.ts'
// atlas:row-imports

export interface PurchaseTables {
  readonly credits: ScopedTable<CreditRow>
  supplierScores: ScopedTable<SupplierScoreRow>
  supplierPrices: ScopedTable<SupplierPriceRow>
  orders: ScopedTable<OrderRow>
  orderLines: ScopedTable<OrderLineRow>
  settings: ScopedTable<SettingsRow>
  moves: ScopedTable<MoveRow>
  returns: ScopedTable<ReturnRow>
  returnLines: ScopedTable<ReturnLineRow>
  requisitions: ScopedTable<RequisitionRow>
  requisitionLines: ScopedTable<RequisitionLineRow>
  matchExceptions: ScopedTable<MatchExceptionRow>
  rfqs: ScopedTable<RfqRow>
  rfqLines: ScopedTable<RfqLineRow>
  bids: ScopedTable<BidRow>
  bidLines: ScopedTable<BidLineRow>
  agreements: ScopedTable<AgreementRow>
  agreementLines: ScopedTable<AgreementLineRow>
  reorderSuggestions: ScopedTable<ReorderSuggestionRow>
  subcontracts: ScopedTable<SubcontractRow>
  importFiles: ScopedTable<ImportFileRow>
  importLines: ScopedTable<ImportLineRow>
  importCosts: ScopedTable<ImportCostRow>
  // atlas:table-types
}
