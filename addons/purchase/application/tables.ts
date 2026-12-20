import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type { MoveRow, OrderLineRow, OrderRow, ReturnLineRow, ReturnRow, SettingsRow, SupplierPriceRow } from './rows.ts'
// atlas:row-imports

export interface PurchaseTables {
  supplierPrices: ScopedTable<SupplierPriceRow>
  orders: ScopedTable<OrderRow>
  orderLines: ScopedTable<OrderLineRow>
  settings: ScopedTable<SettingsRow>
  moves: ScopedTable<MoveRow>
  returns: ScopedTable<ReturnRow>
  returnLines: ScopedTable<ReturnLineRow>
  // atlas:table-types
}
