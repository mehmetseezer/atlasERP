/** Tablo satırları ve modülün tablo kümesi (infrastructure/tables.ts bağlar). */
import type { ScopedTable } from '@atlas/sdk'
import type { LocationUsage, WarehouseType } from '../contracts/index.ts'

export type WarehouseRow = {
  id: string
  company_id: string
  code: string
  name: string
  type: WarehouseType
  address: string
  delivery_steps: number
  receipt_steps: number
  stock_location_id: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type LocationRow = {
  id: string
  company_id: string
  warehouse_id: string | null
  parent_id: string | null
  code: string
  path: string
  name: string
  usage: LocationUsage
  system_key: string | null
  is_blocked: number
  barcode: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type SettingsRow = {
  id: string
  company_id: string
  negative_stock: number
  cost_basis: 'company' | 'warehouse'
  default_cost_method: 'average' | 'fifo' | 'standard'
  delivery_steps: number
  receipt_steps: number
  auto_reserve: 'on_confirm' | 'on_delivery' | 'manual'
  fefo: number
  count_freeze: number
  barcode_required: number
  version: number
  updated_at: string
}

export interface StockTables {
  warehouses: ScopedTable<WarehouseRow>
  locations: ScopedTable<LocationRow>
  settings: ScopedTable<SettingsRow>
  // atlas:table-types
}
