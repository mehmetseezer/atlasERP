import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { ParameterRow } from './parameter.ts'
import type { ItemRow } from './item.ts'
import type { IncentiveRow } from './incentive.ts'
import type { ContractRow } from './contract.ts'
import type { PeriodRow } from './period.ts'
import type { TimesheetRow } from './timesheet.ts'
import type { AdjustmentRow } from './adjustment.ts'
import type { AdvanceRow } from './advance.ts'
import type { GarnishmentRow } from './garnishment.ts'
import type { TerminationRow } from './termination.ts'
import type { SlipLineRow, SlipRow } from './slip.ts'
import type { RetroLineRow, RetroPersonRow, RetroRunRow } from './retro-rows.ts'
import type { SeveranceProvisionLineRow, SeveranceProvisionRow } from './severance-provision-rows.ts'
import type { RecurringItemRow } from './recurring-rows.ts'
// atlas:row-imports

export interface PayrollTables {
  settings: ScopedTable<SettingsRow>
  parameters: ScopedTable<ParameterRow>
  items: ScopedTable<ItemRow>
  incentives: ScopedTable<IncentiveRow>
  contracts: ScopedTable<ContractRow>
  periods: ScopedTable<PeriodRow>
  timesheets: ScopedTable<TimesheetRow>
  adjustments: ScopedTable<AdjustmentRow>
  advances: ScopedTable<AdvanceRow>
  garnishments: ScopedTable<GarnishmentRow>
  terminations: ScopedTable<TerminationRow>
  slips: ScopedTable<SlipRow>
  slipLines: ScopedTable<SlipLineRow>
  severanceProvisions: ScopedTable<SeveranceProvisionRow>
  severanceProvisionLines: ScopedTable<SeveranceProvisionLineRow>
  retroRuns: ScopedTable<RetroRunRow>
  retroPeople: ScopedTable<RetroPersonRow>
  retroLines: ScopedTable<RetroLineRow>
  recurringItems: ScopedTable<RecurringItemRow>
  // atlas:table-types
}
