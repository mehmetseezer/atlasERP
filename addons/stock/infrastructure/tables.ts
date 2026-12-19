import type { RegisterContext } from '@atlas/sdk'
import type { LocationRow, SettingsRow, StockTables, WarehouseRow } from '../application/rows.ts'
// atlas:row-imports

export function stockTables(data: RegisterContext['data']): StockTables {
  return {
    warehouses: data.table<WarehouseRow>('stock_warehouses'),
    locations: data.table<LocationRow>('stock_locations'),
    settings: data.table<SettingsRow>('stock_settings'),
    // atlas:tables
  }
}
