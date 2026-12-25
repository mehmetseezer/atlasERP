import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { EquipmentTypeRow } from './equipment-type.ts'
import type { FailureCodeRow } from './failure-code.ts'
import type { TeamRow } from './team.ts'
import type { TeamLineRow } from './team-line.ts'
import type { ChecklistRow } from './checklist.ts'
import type { ChecklistLineRow } from './checklist-line.ts'
import type { EquipmentRow } from './equipment.ts'
import type { MeterRow } from './meter.ts'
import type { MeterReadingRow } from './meter-reading.ts'
import type { PlanRow } from './plan.ts'
import type { PlanLineRow } from './plan-line.ts'
import type { WorkOrderRow } from './work-order-row.ts'
import type { RequestRow } from './request.ts'
import type { DowntimeRow, WorkOrderCheckRow, WorkOrderLaborRow, WorkOrderPartRow } from './rows.ts'
// atlas:row-imports

export interface MaintenanceTables {
  settings: ScopedTable<SettingsRow>
  equipmentTypes: ScopedTable<EquipmentTypeRow>
  failureCodes: ScopedTable<FailureCodeRow>
  teams: ScopedTable<TeamRow>
  teamLines: ScopedTable<TeamLineRow>
  checklists: ScopedTable<ChecklistRow>
  checklistLines: ScopedTable<ChecklistLineRow>
  equipmentList: ScopedTable<EquipmentRow>
  meters: ScopedTable<MeterRow>
  meterReadings: ScopedTable<MeterReadingRow>
  plans: ScopedTable<PlanRow>
  planLines: ScopedTable<PlanLineRow>
  workOrders: ScopedTable<WorkOrderRow>
  requests: ScopedTable<RequestRow>
  downtimes: ScopedTable<DowntimeRow>
  workOrderChecks: ScopedTable<WorkOrderCheckRow>
  workOrderParts: ScopedTable<WorkOrderPartRow>
  workOrderLabor: ScopedTable<WorkOrderLaborRow>
  // atlas:table-types
}
