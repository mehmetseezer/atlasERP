/** İcralar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetEmployee as HrGetEmployee } from '@atlas/addon-hr/contracts'
import type { GarnishmentRefs } from '../../application/garnishment.ts'

export const garnishmentRefs = (bus: () => QueryBus): GarnishmentRefs => ({
  employeeId: (id) => bus().ask(HrGetEmployee, { id }),
})
