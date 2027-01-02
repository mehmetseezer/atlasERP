/** Hat fiyatları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import type { RateRefs } from '../../application/rate.ts'

export const rateRefs = (bus: () => QueryBus): RateRefs => ({
  customerId: (id) => bus().ask(ContactsGetPartner, { id }),
})
