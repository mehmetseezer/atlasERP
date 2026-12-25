/**
 * Ekipmanlar: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportEquipmentList,
  type EquipmentDto,
} from '../contracts/index.ts'
import { toEquipment, type EquipmentRow } from './equipment.ts'

const EXPORT = { permission: 'maintenance.equipment.export' } as const

export function equipmentReportQueryHandlers(table: ScopedTable<EquipmentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, EquipmentDto[]> = {
    query: ExportEquipmentList,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toEquipment)
    },
  }
  return [all]
}
