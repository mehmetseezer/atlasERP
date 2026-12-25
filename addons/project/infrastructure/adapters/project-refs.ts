/** Projeler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import { GetTax as BaseGetTax, GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { ProjectRefs } from '../../application/project.ts'

export const projectRefs = (bus: () => QueryBus): ProjectRefs => ({
  partnerId: (id) => bus().ask(ContactsGetPartner, { id }),
  managerUserId: (id) => bus().ask(BaseGetUser, { id }),
  taxId: (id) => bus().ask(BaseGetTax, { id }),
})
