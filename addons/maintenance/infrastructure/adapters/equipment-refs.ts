/** Ekipmanlar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { EquipmentRefs } from '../../application/equipment.ts'
import type { MaintenanceServices } from '../../application/rows.ts'
import type { MaintenanceTables } from '../../application/tables.ts'

export const equipmentRefs = (t: Pick<MaintenanceTables, 'equipmentTypes' | 'equipmentList' | 'teams'>, s: MaintenanceServices): EquipmentRefs => ({
  typeId: (id) => t.equipmentTypes.findOne({ id }),
  parentId: (id) => t.equipmentList.findOne({ id }),
  teamId: (id) => t.teams.findOne({ id }),
  workcenterId: async (id) => (await s.workcenters()?.list())?.find((x) => x.value === id),
  assetId: async (id) => (await s.assets()?.list())?.find((x) => x.value === id),
})
