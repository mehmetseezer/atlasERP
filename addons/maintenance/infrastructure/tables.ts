import type { RegisterContext } from '@atlas/sdk'
import type { MaintenanceTables } from '../application/tables.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { EquipmentTypeRow } from '../application/equipment-type.ts'
import type { FailureCodeRow } from '../application/failure-code.ts'
import type { TeamRow } from '../application/team.ts'
import type { TeamLineRow } from '../application/team-line.ts'
import type { ChecklistRow } from '../application/checklist.ts'
import type { ChecklistLineRow } from '../application/checklist-line.ts'
import type { EquipmentRow } from '../application/equipment.ts'
import type { MeterRow } from '../application/meter.ts'
import type { MeterReadingRow } from '../application/meter-reading.ts'
import type { PlanRow } from '../application/plan.ts'
import type { PlanLineRow } from '../application/plan-line.ts'
import type { WorkOrderRow } from '../application/work-order-row.ts'
import type { RequestRow } from '../application/request.ts'
import type { DowntimeRow, WorkOrderCheckRow, WorkOrderLaborRow, WorkOrderPartRow } from '../application/rows.ts'
// atlas:row-imports

export function maintenanceTables(data: RegisterContext['data']): MaintenanceTables {
  return {
    settings: data.table<SettingsRow>('maintenance_settings'),
    equipmentTypes: data.table<EquipmentTypeRow>('maintenance_equipment_types'),
    failureCodes: data.table<FailureCodeRow>('maintenance_failure_codes'),
    teams: data.table<TeamRow>('maintenance_teams'),
    teamLines: data.table<TeamLineRow>('maintenance_team_lines'),
    checklists: data.table<ChecklistRow>('maintenance_checklists'),
    checklistLines: data.table<ChecklistLineRow>('maintenance_checklist_lines'),
    equipmentList: data.table<EquipmentRow>('maintenance_equipment_list'),
    meters: data.table<MeterRow>('maintenance_meters'),
    meterReadings: data.table<MeterReadingRow>('maintenance_meter_readings'),
    plans: data.table<PlanRow>('maintenance_plans'),
    planLines: data.table<PlanLineRow>('maintenance_plan_lines'),
    workOrders: data.table<WorkOrderRow>('maintenance_work_orders'),
    requests: data.table<RequestRow>('maintenance_requests'),
    downtimes: data.table<DowntimeRow>('maintenance_downtimes'),
    workOrderChecks: data.table<WorkOrderCheckRow>('maintenance_wo_checks'),
    workOrderParts: data.table<WorkOrderPartRow>('maintenance_wo_parts'),
    workOrderLabor: data.table<WorkOrderLaborRow>('maintenance_wo_labor'),
    // atlas:tables
  }
}
