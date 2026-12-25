/** Pozisyonlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { PositionRefs } from '../../application/position.ts'
import type { HrTables } from '../../application/tables.ts'

export const positionRefs = (t: Pick<HrTables, 'departments'>): PositionRefs => ({
  departmentId: (id) => t.departments.findOne({ id }),
})
