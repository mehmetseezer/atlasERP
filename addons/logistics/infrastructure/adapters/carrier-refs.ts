/** Nakliyeciler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import type { CarrierRefs } from '../../application/carrier.ts'

export const carrierRefs = (bus: () => QueryBus): CarrierRefs => ({
  partnerId: (id) => bus().ask(ContactsGetPartner, { id }),
})
