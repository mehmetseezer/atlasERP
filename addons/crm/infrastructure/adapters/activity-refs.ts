/** Aktiviteler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { ActivityRefs } from '../../application/activity.ts'
import type { CrmTables } from '../../application/tables.ts'

export const activityRefs = (t: Pick<CrmTables, 'opportunities' | 'leads'>, bus: () => QueryBus): ActivityRefs => ({
  ownerId: (id) => bus().ask(BaseGetUser, { id }),
  opportunityId: (id) => t.opportunities.findOne({ id }),
  leadId: (id) => t.leads.findOne({ id }),
})
