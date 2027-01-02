import type { RegisterContext } from '@atlas/sdk'
import type {
  CostClosingRow,
  CostLayerRow,
  CostRow,
  CountLineRow,
  CountRow,
  LocationRow,
  LotRow,
  MoveRow,
  QuantRow,
  ReservationRow,
  SettingsRow,
  StockTables,
  TransferLineRow,
  TransferRow,
  ValuationRow,
  WarehouseRow,
} from '../application/rows.ts'
import type { AdjustmentLineRow, AdjustmentRow, PackageLineRow, PackageRow, PeriodLockRow } from '../application/rows.ts'
import type { ReorderRuleRow } from '../application/reorder-rule.ts'
// atlas:row-imports

export function stockTables(data: RegisterContext['data']): StockTables {
  return {
    warehouses: data.table<WarehouseRow>('stock_warehouses'),
    locations: data.table<LocationRow>('stock_locations'),
    settings: data.table<SettingsRow>('stock_settings'),
    transfers: data.table<TransferRow>('stock_transfers', { sealed: { carrier_tax_id: {}, driver_national_id: {} } }),
    transferLines: data.table<TransferLineRow>('stock_transfer_lines'),
    lots: data.table<LotRow>('stock_lots'),
    moves: data.table<MoveRow>('stock_moves'),
    quants: data.table<QuantRow>('stock_quants'),
    costs: data.table<CostRow>('stock_average_costs'),
    costLayers: data.table<CostLayerRow>('stock_cost_layers'),
    valuations: data.table<ValuationRow>('stock_valuations'),
    reservations: data.table<ReservationRow>('stock_reservations'),
    counts: data.table<CountRow>('stock_counts'),
    countLines: data.table<CountLineRow>('stock_count_lines'),
    costClosings: data.table<CostClosingRow>('stock_cost_closings'),
    reorderRules: data.table<ReorderRuleRow>('stock_reorder_rules'),
    packages: data.table<PackageRow>('stock_packages'),
    packageLines: data.table<PackageLineRow>('stock_package_lines'),
    periodLocks: data.table<PeriodLockRow>('stock_period_locks'),
    adjustments: data.table<AdjustmentRow>('stock_adjustments'),
    adjustmentLines: data.table<AdjustmentLineRow>('stock_adjustment_lines'),
    // atlas:tables
  }
}
