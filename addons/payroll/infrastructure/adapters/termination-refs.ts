/** Kıdem ve ihbar hesabı: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetEmployee as HrGetEmployee } from '@atlas/addon-hr/contracts'
import type { TerminationRefs } from '../../application/termination.ts'

export const terminationRefs = (bus: () => QueryBus): TerminationRefs => ({
  employeeId: (id) => bus().ask(HrGetEmployee, { id }),
})
