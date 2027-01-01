/** Dış şoförler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { CarrierDriverRefs } from '../../application/carrier-driver.ts'
import type { LogisticsTables } from '../../application/tables.ts'

export const carrierDriverRefs = (t: Pick<LogisticsTables, 'carriers'>): CarrierDriverRefs => ({
  carrierId: (id) => t.carriers.findOne({ id }),
})
