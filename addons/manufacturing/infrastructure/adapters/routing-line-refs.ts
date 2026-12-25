/** Rota satırları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { RoutingLineRefs } from '../../application/routing-line.ts'
import type { ManufacturingTables } from '../../application/tables.ts'

export const routingLineRefs = (t: Pick<ManufacturingTables, 'workcenters'>): RoutingLineRefs => ({
  workcenterId: (id) => t.workcenters.findOne({ id }),
})
