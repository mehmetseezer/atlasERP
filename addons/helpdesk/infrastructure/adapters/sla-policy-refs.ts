/** SLA politikaları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartnerGroup as ContactsGetPartnerGroup } from '@atlas/addon-contacts/contracts'
import type { SlaPolicyRefs } from '../../application/sla-policy.ts'
import type { HelpdeskTables } from '../../application/tables.ts'

export const slaPolicyRefs = (t: Pick<HelpdeskTables, 'categories'>, bus: () => QueryBus): SlaPolicyRefs => ({
  categoryId: (id) => t.categories.findOne({ id }),
  partnerGroupId: (id) => bus().ask(ContactsGetPartnerGroup, { id }),
})
