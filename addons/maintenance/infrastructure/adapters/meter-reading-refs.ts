/** Sayaç okumaları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { MeterReadingRefs } from '../../application/meter-reading.ts'
import type { MaintenanceTables } from '../../application/tables.ts'

export const meterReadingRefs = (t: Pick<MaintenanceTables, 'meters'>): MeterReadingRefs => ({
  meterId: (id) => t.meters.findOne({ id }),
})
