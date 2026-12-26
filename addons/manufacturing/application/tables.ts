import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { RoutingRow } from './routing.ts'
import type { RoutingLineRow } from './routing-line.ts'
import type { BomLineRow, BomRow, WorkOrderRow, WorkcenterRow } from './rows.ts'
import type { DowntimeRow, OpPlanRow, WoMaterialRow, WoOperationRow, WoReportRow } from './production-rows.ts'
import type { PlanningRuleRow } from './planning-rule.ts'
import type { ForecastRow } from './forecast.ts'
import type { ForecastLineRow } from './forecast-line.ts'
import type { MrpRequirementRow, MrpRunRow, MrpSuggestionRow } from './mrp-rows.ts'
import type { OperatorRow } from './operator.ts'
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
  opPlans: ScopedTable<OpPlanRow>
  planningRules: ScopedTable<PlanningRuleRow>
  forecasts: ScopedTable<ForecastRow>
  forecastLines: ScopedTable<ForecastLineRow>
  mrpRuns: ScopedTable<MrpRunRow>
  mrpSuggestions: ScopedTable<MrpSuggestionRow>
  mrpRequirements: ScopedTable<MrpRequirementRow>
  operators: ScopedTable<OperatorRow>
  downtimes: ScopedTable<DowntimeRow>
  // atlas:table-types
}
