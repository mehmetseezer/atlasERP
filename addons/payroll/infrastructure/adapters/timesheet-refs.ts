/** Puantajlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetEmployee as HrGetEmployee } from '@atlas/addon-hr/contracts'
import type { TimesheetRefs } from '../../application/timesheet.ts'
import type { PayrollTables } from '../../application/tables.ts'

export const timesheetRefs = (t: Pick<PayrollTables, 'periods'>, bus: () => QueryBus): TimesheetRefs => ({
  periodId: (id) => t.periods.findOne({ id }),
  employeeId: (id) => bus().ask(HrGetEmployee, { id }),
})
