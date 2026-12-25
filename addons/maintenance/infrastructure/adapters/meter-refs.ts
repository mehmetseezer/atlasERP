/** Sayaçlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { MeterRefs } from '../../application/meter.ts'
import type { MaintenanceTables } from '../../application/tables.ts'

export const meterRefs = (t: Pick<MaintenanceTables, 'equipmentList'>): MeterRefs => ({
  equipmentId: (id) => t.equipmentList.findOne({ id }),
})
