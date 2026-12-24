/** Adaylar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetTaxOffice as BaseGetTaxOffice, GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import type { LeadRefs } from '../../application/lead.ts'
import type { CrmTables } from '../../application/tables.ts'

export const leadRefs = (t: Pick<CrmTables, 'sources' | 'campaigns' | 'opportunities' | 'stages'>, bus: () => QueryBus): LeadRefs => ({
  taxOfficeId: (id) => bus().ask(BaseGetTaxOffice, { id }),
  sourceId: (id) => t.sources.findOne({ id }),
  campaignId: (id) => t.campaigns.findOne({ id }),
  ownerId: (id) => bus().ask(BaseGetUser, { id }),
  partnerId: (id) => bus().ask(ContactsGetPartner, { id }),
  opportunityId: (id) => t.opportunities.findOne({ id }),
  stageId: (id) => t.stages.findOne({ id }),
})
