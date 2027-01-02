import type { RegisterContext } from '@atlas/sdk'
import type { PayrollTables } from '../application/tables.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { ParameterRow } from '../application/parameter.ts'
import type { ItemRow } from '../application/item.ts'
import type { IncentiveRow } from '../application/incentive.ts'
import type { ContractRow } from '../application/contract.ts'
import type { PeriodRow } from '../application/period.ts'
import type { TimesheetRow } from '../application/timesheet.ts'
import type { AdjustmentRow } from '../application/adjustment.ts'
import type { AdvanceRow } from '../application/advance.ts'
import type { GarnishmentRow } from '../application/garnishment.ts'
import type { TerminationRow } from '../application/termination.ts'
import type { SlipLineRow, SlipRow } from '../application/slip.ts'
import type { RetroLineRow, RetroPersonRow, RetroRunRow } from '../application/retro-rows.ts'
import type { SeveranceProvisionLineRow, SeveranceProvisionRow } from '../application/severance-provision-rows.ts'
import type { RecurringItemRow } from '../application/recurring-rows.ts'
// atlas:row-imports

export function payrollTables(data: RegisterContext['data']): PayrollTables {
  return {
    settings: data.table<SettingsRow>('payroll_settings'),
    parameters: data.table<ParameterRow>('payroll_parameters'),
    items: data.table<ItemRow>('payroll_items'),
    incentives: data.table<IncentiveRow>('payroll_incentives'),
    contracts: data.table<ContractRow>('payroll_contracts'),
    periods: data.table<PeriodRow>('payroll_periods'),
    timesheets: data.table<TimesheetRow>('payroll_timesheets'),
    adjustments: data.table<AdjustmentRow>('payroll_adjustments'),
    advances: data.table<AdvanceRow>('payroll_advances'),
    garnishments: data.table<GarnishmentRow>('payroll_garnishments'),
    terminations: data.table<TerminationRow>('payroll_terminations'),
    slips: data.table<SlipRow>('payroll_slips'),
    slipLines: data.table<SlipLineRow>('payroll_slip_lines'),
    severanceProvisions: data.table<SeveranceProvisionRow>('payroll_severance_provisions'),
    severanceProvisionLines: data.table<SeveranceProvisionLineRow>('payroll_severance_provision_lines'),
    retroRuns: data.table<RetroRunRow>('payroll_retro_runs'),
    retroPeople: data.table<RetroPersonRow>('payroll_retro_people'),
    retroLines: data.table<RetroLineRow>('payroll_retro_lines'),
    recurringItems: data.table<RecurringItemRow>('payroll_recurring_items'),
    // atlas:tables
  }
}
