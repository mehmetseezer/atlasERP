/** Uygulama katmanının bağımlılıkları ve izinleri (Modül Kitapçığı stock, "İzinler"). */
import type { StockTables } from './rows.ts'

export interface StockDeps {
  readonly t: StockTables
}

/** Stok ekranlarını ve kurulum listelerini okumak */
export const READ = { permission: 'stock.move.read' } as const
export const WAREHOUSE_MANAGE = { permission: 'stock.warehouse.manage' } as const
export const SETTINGS = { permission: 'stock.settings.manage' } as const

export const WAREHOUSE_RESOURCE = 'stock.warehouse'
export const LOCATION_RESOURCE = 'stock.location'
