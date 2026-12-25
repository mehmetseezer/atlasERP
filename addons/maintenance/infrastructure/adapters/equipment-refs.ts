/** Ekipmanlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { EquipmentRefs } from '../../application/equipment.ts'
import type { MaintenanceTables } from '../../application/tables.ts'

export const equipmentRefs = (t: Pick<MaintenanceTables, 'equipmentTypes' | 'equipmentList' | 'teams'>): EquipmentRefs => ({
  typeId: (id) => t.equipmentTypes.findOne({ id }),
  parentId: (id) => t.equipmentList.findOne({ id }),
  teamId: (id) => t.teams.findOne({ id }),
})
