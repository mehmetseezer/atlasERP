/** Ekipmanlar: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { EquipmentDto } from './equipment.ts'

/** İzin: maintenance.equipment.export. Bütün kayıtlar. */
export const ExportEquipmentList = defineQuery<Record<string, never>, EquipmentDto[]>('maintenance.export-equipment-list.v1')
