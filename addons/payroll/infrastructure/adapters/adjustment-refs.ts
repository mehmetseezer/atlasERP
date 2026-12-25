/** Değişken girişler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetEmployee as HrGetEmployee } from '@atlas/addon-hr/contracts'
import type { AdjustmentRefs } from '../../application/adjustment.ts'
import type { PayrollTables } from '../../application/tables.ts'

export const adjustmentRefs = (t: Pick<PayrollTables, 'periods' | 'items'>, bus: () => QueryBus): AdjustmentRefs => ({
  periodId: (id) => t.periods.findOne({ id }),
  employeeId: (id) => bus().ask(HrGetEmployee, { id }),
  itemId: (id) => t.items.findOne({ id }),
})
