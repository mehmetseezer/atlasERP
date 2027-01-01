/** Düzenli işler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ScheduleRefs } from '../../application/schedule.ts'
import type { LogisticsTables } from '../../application/tables.ts'

export const scheduleRefs = (t: Pick<LogisticsTables, 'orders'>): ScheduleRefs => ({
  orderId: (id) => t.orders.findOne({ id, parent_id: null }),
})
