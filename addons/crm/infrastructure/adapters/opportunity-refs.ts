/** Fırsatlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import { GetQuotation as SalesGetQuotation } from '@atlas/addon-sales/contracts'
import type { OpportunityRefs } from '../../application/opportunity.ts'
import type { CrmTables } from '../../application/tables.ts'

export const opportunityRefs = (t: Pick<CrmTables, 'stages' | 'campaigns' | 'lostReasons'>, bus: () => QueryBus): OpportunityRefs => ({
  partnerId: (id) => bus().ask(ContactsGetPartner, { id }),
  stageId: (id) => t.stages.findOne({ id }),
  ownerId: (id) => bus().ask(BaseGetUser, { id }),
  campaignId: (id) => t.campaigns.findOne({ id }),
  quotationId: (id) => bus().ask(SalesGetQuotation, { id }),
  lostReasonId: (id) => t.lostReasons.findOne({ id }),
  stageIdValues: async (id) => {
    const r = await t.stages.findOne({ id })
    return r && { label: r.name, probability: r.probability, requiresRevenue: r.requires_revenue === 1, requiresClose: r.requires_close === 1 }
  },
})
