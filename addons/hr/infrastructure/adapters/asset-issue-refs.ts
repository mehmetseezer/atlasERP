/** Zimmetler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { AssetIssueRefs } from '../../application/asset-issue.ts'
import type { HrTables } from '../../application/tables.ts'

export const assetIssueRefs = (t: Pick<HrTables, 'employees'>, bus: () => QueryBus): AssetIssueRefs => ({
  employeeId: (id) => t.employees.findOne({ id }),
  issuedByUserId: (id) => bus().ask(BaseGetUser, { id }),
})
