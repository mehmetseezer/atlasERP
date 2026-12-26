import type { RegisterContext } from '@atlas/sdk'
import type { ManufacturingTables } from '../application/tables.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { WorkcenterRow } from '../application/workcenter.ts'
import type { RoutingRow } from '../application/routing.ts'
import type { RoutingLineRow } from '../application/routing-line.ts'
import type { BomRow } from '../application/bom.ts'
import type { BomLineRow } from '../application/bom-line.ts'
import type { WorkOrderRow } from '../application/work-order.ts'
import type { DowntimeRow, OpPlanRow, WoMaterialRow, WoOperationRow, WoReportRow } from '../application/production-rows.ts'
import type { PlanningRuleRow } from '../application/planning-rule.ts'
import type { ForecastRow } from '../application/forecast.ts'
import type { ForecastLineRow } from '../application/forecast-line.ts'
import type { MrpRequirementRow, MrpRunRow, MrpSuggestionRow } from '../application/mrp-rows.ts'
import type { OperatorRow } from '../application/operator.ts'
// atlas:row-imports

export function manufacturingTables(data: RegisterContext['data']): ManufacturingTables {
  return {
    settings: data.table<SettingsRow>('manufacturing_settings'),
    workcenters: data.table<WorkcenterRow>('manufacturing_workcenters'),
    routings: data.table<RoutingRow>('manufacturing_routings'),
    routingLines: data.table<RoutingLineRow>('manufacturing_routing_lines'),
    boms: data.table<BomRow>('manufacturing_boms'),
    bomLines: data.table<BomLineRow>('manufacturing_bom_lines'),
    workOrders: data.table<WorkOrderRow>('manufacturing_work_orders'),
    woMaterials: data.table<WoMaterialRow>('manufacturing_wo_materials'),
    woOperations: data.table<WoOperationRow>('manufacturing_wo_operations'),
    woReports: data.table<WoReportRow>('manufacturing_wo_reports'),
    opPlans: data.table<OpPlanRow>('manufacturing_op_plans'),
    planningRules: data.table<PlanningRuleRow>('manufacturing_planning_rules'),
    forecasts: data.table<ForecastRow>('manufacturing_forecasts'),
    forecastLines: data.table<ForecastLineRow>('manufacturing_forecast_lines'),
    mrpRuns: data.table<MrpRunRow>('manufacturing_mrp_runs'),
    mrpSuggestions: data.table<MrpSuggestionRow>('manufacturing_mrp_suggestions'),
    mrpRequirements: data.table<MrpRequirementRow>('manufacturing_mrp_requirements'),
    operators: data.table<OperatorRow>('manufacturing_operators'),
    downtimes: data.table<DowntimeRow>('manufacturing_workcenter_downtimes'),
    // atlas:tables
  }
}
