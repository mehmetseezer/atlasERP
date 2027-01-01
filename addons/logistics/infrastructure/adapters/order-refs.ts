/** Taşıma işleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { OrderRefs } from '../../application/order.ts'

export const orderRefs = (bus: () => QueryBus): OrderRefs => ({
  customerId: (id) => bus().ask(ContactsGetPartner, { id }),
  ownerId: (id) => bus().ask(BaseGetUser, { id }),
})
