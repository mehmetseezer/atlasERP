/** Nakliyeci teklifleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { OfferRefs } from '../../application/offer.ts'
import type { LogisticsTables } from '../../application/tables.ts'

export const offerRefs = (t: Pick<LogisticsTables, 'orders' | 'carriers'>): OfferRefs => ({
  orderId: (id) => t.orders.findOne({ id }),
  carrierId: (id) => t.carriers.findOne({ id }),
})
