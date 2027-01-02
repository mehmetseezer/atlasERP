/** Tablo satırları ve modülün tablo kümesi (infrastructure/tables.ts bağlar). */
import type { ScopedTable } from '@atlas/sdk'
import type { AdjustmentReason, AdjustmentStatus, LocationUsage, TransferStage, TransferStatus, TransferType, WarehouseType } from '../contracts/index.ts'
import type { ReorderRuleRow } from './reorder-rule.ts'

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
  /** Deponun bildirimlerini alan kullanıcı */
  manager_user_id: string | null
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
  /** Fasoncunun lokasyonu (ADR-0020) */
  partner_id: string | null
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
  /** Stok bildirimlerinin alıcıları (virgülle ayrılmış kullanıcı kimlikleri) */
  alert_user_ids: string
  expiry_alert_days: number
  /** Ölçek 2; boş = sayım farkı bildirimi kapalı */
  count_alert_value: string
  /** 1 ise depolar arası transferde mal karşı depo teslim alana kadar yoldadır (ADR-0077) */
  transit_receipt: number
  /** Ölçek 2; boş değilse bu tutarı aşan düzeltme fişini açan kişi onaylayamaz */
  adjustment_limit: string
  version: number
  updated_at: string
}

export type TransferRow = {
  id: string
  company_id: string
  number: string
  type: TransferType
  status: TransferStatus
  warehouse_id: string
  from_location_id: string
  to_location_id: string
  partner_id: string | null
  /** Malın sahibi cari; boşsa mal şirketindir (ADR-0074) */
  owner_id: string | null
  delivery_address: string
  scheduled_date: string
  done_date: string | null
  source_type: string
  source_id: string
  source_no: string
  carrier: string
  carrier_tax_id: string
  vehicle_plate: string
  trailer_plate: string
  driver_name: string
  driver_national_id: string
  backorder_of_id: string | null
  return_of_id: string | null
  steps: number
  stage: TransferStage
  origin_transfer_id: string | null
  /** Mal kabulde tedarikçinin irsaliyesi */
  document_no: string
  document_date: string | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

export type TransferLineRow = {
  id: string
  company_id: string
  transfer_id: string
  sequence: number
  variant_id: string
  uom_code: string
  qty_demand: string
  qty_done: string
  from_location_id: string
  to_location_id: string
  source_line_id: string
  unit_cost: string | null
  return_of_line_id: string | null
  qty_picked: string
  final_location_id: string | null
}

export type PackageRow = {
  id: string
  company_id: string
  transfer_id: string
  number: string
  weight: string
  created_at: string
}

export type PackageLineRow = {
  id: string
  company_id: string
  package_id: string
  transfer_id: string
  transfer_line_id: string
  qty: string
}

export type PeriodLockRow = {
  id: string
  company_id: string
  period: string
  locked_by: string | null
  locked_at: string
}

export type LotRow = {
  id: string
  company_id: string
  variant_id: string
  code: string
  is_serial: number
  expiry_date: string | null
  production_date: string | null
  supplier_lot: string
  created_at: string
}

export type MoveRow = {
  id: string
  company_id: string
  variant_id: string
  qty: string
  from_location_id: string
  to_location_id: string
  lot_id: string | null
  owner_id: string | null
  date: string
  transfer_id: string | null
  transfer_line_id: string | null
  unit_cost: string
  value: string
  reason: string
  created_at: string
}

export type QuantRow = {
  id: string
  company_id: string
  variant_id: string
  location_id: string
  lot_id: string | null
  owner_id: string | null
  qty: string
  reserved_qty: string
  updated_at: string
}

export type CostRow = {
  id: string
  company_id: string
  variant_id: string
  warehouse_id: string
  method: 'average' | 'fifo'
  qty: string
  avg_cost: string
  updated_at: string
}

export type CostLayerRow = {
  id: string
  company_id: string
  variant_id: string
  warehouse_id: string
  move_id: string
  qty_remaining: string
  unit_cost: string
  created_at: string
}

export type ValuationRow = {
  id: string
  company_id: string
  move_id: string
  variant_id: string
  qty: string
  value: string
  account_role: 'inventory' | 'cogs' | 'variance' | 'scrap' | 'production'
  posted: number
  created_at: string
}

export type ReservationRow = {
  id: string
  company_id: string
  variant_id: string
  warehouse_id: string
  location_id: string
  lot_id: string | null
  owner_id: string | null
  qty: string
  source_type: string
  source_id: string
  source_line_id: string
  transfer_line_id: string | null
  status: 'active' | 'released' | 'consumed'
  created_at: string
  updated_at: string
}

export type CountRow = {
  id: string
  company_id: string
  number: string
  warehouse_id: string
  location_id: string
  type: 'full' | 'cycle' | 'product'
  /** JSON dizi */
  variant_ids: string
  count_date: string
  freeze: number
  status: 'draft' | 'in_progress' | 'review' | 'done' | 'cancelled'
  notes: string
  started_at: string | null
  done_at: string | null
  created_at: string
  updated_at: string
  version: number
}

export type CountLineRow = {
  id: string
  company_id: string
  count_id: string
  variant_id: string
  location_id: string
  lot_id: string | null
  owner_id: string | null
  qty_expected: string
  qty_counted: string | null
  counted_by: string | null
  move_id: string | null
  /** 1 ise incelemede yeniden saydırıldı */
  recount: number
  created_at: string
  updated_at: string
}

export type AdjustmentRow = {
  id: string
  company_id: string
  number: string
  warehouse_id: string
  reason: AdjustmentReason
  date: string
  status: AdjustmentStatus
  notes: string
  return_note: string
  created_by: string | null
  approved_by: string | null
  done_at: string | null
  version: number
  created_at: string
  updated_at: string
}

export type AdjustmentLineRow = {
  id: string
  company_id: string
  adjustment_id: string
  sequence: number
  variant_id: string
  location_id: string
  lot_id: string | null
  owner_id: string | null
  qty: string
  value: string
}

export type CostClosingRow = {
  id: string
  company_id: string
  period: string
  period_end: string
  total_value: string
  warehouses: string
  closed_by: string | null
  closed_at: string
}

export interface StockTables {
  warehouses: ScopedTable<WarehouseRow>
  locations: ScopedTable<LocationRow>
  settings: ScopedTable<SettingsRow>
  transfers: ScopedTable<TransferRow>
  transferLines: ScopedTable<TransferLineRow>
  lots: ScopedTable<LotRow>
  moves: ScopedTable<MoveRow>
  quants: ScopedTable<QuantRow>
  costs: ScopedTable<CostRow>
  costLayers: ScopedTable<CostLayerRow>
  valuations: ScopedTable<ValuationRow>
  reservations: ScopedTable<ReservationRow>
  counts: ScopedTable<CountRow>
  countLines: ScopedTable<CountLineRow>
  costClosings: ScopedTable<CostClosingRow>
  reorderRules: ScopedTable<ReorderRuleRow>
  packages: ScopedTable<PackageRow>
  packageLines: ScopedTable<PackageLineRow>
  periodLocks: ScopedTable<PeriodLockRow>
  adjustments: ScopedTable<AdjustmentRow>
  adjustmentLines: ScopedTable<AdjustmentLineRow>
  // atlas:table-types
}
