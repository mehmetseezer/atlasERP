/** Ücret tanımları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetEmployee as HrGetEmployee } from '@atlas/addon-hr/contracts'
import type { ContractRefs } from '../../application/contract.ts'
import type { PayrollTables } from '../../application/tables.ts'

export const contractRefs = (t: Pick<PayrollTables, 'incentives'>, bus: () => QueryBus): ContractRefs => ({
  employeeId: (id) => bus().ask(HrGetEmployee, { id }),
  incentiveId: (id) => t.incentives.findOne({ id }),
})
