import type { RegisterContext } from '@atlas/sdk'
import type { PurchaseTables } from '../application/tables.ts'
import type { OrderLineRow, OrderRow, SettingsRow, SupplierPriceRow } from '../application/rows.ts'
// atlas:row-imports

export function purchaseTables(data: RegisterContext['data']): PurchaseTables {
  return {
    supplierPrices: data.table<SupplierPriceRow>('purchase_supplier_prices'),
    orders: data.table<OrderRow>('purchase_orders'),
    orderLines: data.table<OrderLineRow>('purchase_order_lines'),
    settings: data.table<SettingsRow>('purchase_settings'),
    // atlas:tables
  }
}
