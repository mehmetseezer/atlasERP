/** Avanslar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetEmployee as HrGetEmployee } from '@atlas/addon-hr/contracts'
import type { AdvanceRefs } from '../../application/advance.ts'

export const advanceRefs = (bus: () => QueryBus): AdvanceRefs => ({
  employeeId: (id) => bus().ask(HrGetEmployee, { id }),
})
