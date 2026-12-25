/** Ekipman performansı raporu: arıza, duruş, MTBF, MTTR, plan uyumu ve maliyet. */
import { defineQuery } from '@atlas/sdk'

export interface EquipmentPerformanceInput {
  /** YYYY-AA-GG; iki gün de dahil */
  readonly from: string
  readonly to: string
  readonly teamId?: string
  readonly typeId?: string
}
export interface EquipmentPerformanceRow {
  readonly equipmentId: string
  readonly code: string
  readonly name: string
  readonly failures: number
  readonly breakdownMinutes: number
  readonly maintenanceMinutes: number
  readonly mtbf: number | null
  readonly mttr: number | null
  readonly compliance: number | null
  readonly laborCost: string
  readonly partsCost: string
}
/** İzin: maintenance.equipment.report. Kullanımdaki ve dönemde kaydı olan ekipmanlar, en çok duran önce. */
export const RunEquipmentPerformance = defineQuery<EquipmentPerformanceInput, EquipmentPerformanceRow[]>('maintenance.run-equipment-performance.v1')
