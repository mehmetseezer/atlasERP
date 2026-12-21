import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type { OrderLineRow, OrderRow, SettingsRow, SupplierPriceRow } from './rows.ts'
// atlas:row-imports

export interface PurchaseTables {
  supplierPrices: ScopedTable<SupplierPriceRow>
  orders: ScopedTable<OrderRow>
  orderLines: ScopedTable<OrderLineRow>
  settings: ScopedTable<SettingsRow>
  // atlas:table-types
}
