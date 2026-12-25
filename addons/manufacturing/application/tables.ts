import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { RoutingRow } from './routing.ts'
import type { RoutingLineRow } from './routing-line.ts'
import type { BomLineRow, BomRow, WorkOrderRow, WorkcenterRow } from './rows.ts'
import type { WoMaterialRow, WoOperationRow, WoReportRow } from './production-rows.ts'
// atlas:row-imports

export interface ManufacturingTables {
  settings: ScopedTable<SettingsRow>
  workcenters: ScopedTable<WorkcenterRow>
  routings: ScopedTable<RoutingRow>
  routingLines: ScopedTable<RoutingLineRow>
  boms: ScopedTable<BomRow>
  bomLines: ScopedTable<BomLineRow>
  workOrders: ScopedTable<WorkOrderRow>
  woMaterials: ScopedTable<WoMaterialRow>
  woOperations: ScopedTable<WoOperationRow>
  woReports: ScopedTable<WoReportRow>
  // atlas:table-types
}
