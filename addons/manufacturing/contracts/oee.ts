/** Ekipman etkinliği (OEE) raporu. */
import { defineQuery } from '@atlas/sdk'

export interface OeeInput {
  /** YYYY-AA-GG; iki gün de dahil */
  readonly from: string
  readonly to: string
  readonly workcenterId?: string
}
/** Oranlar yüzde, süreler dakika; ikisi de iki ondalıklı metin. Veri yoksa oran null. */
export interface OeeRow {
  readonly workcenterId: string
  readonly code: string
  readonly name: string
  readonly operations: number
  readonly plannedMinutes: string
  readonly breakdownMinutes: string
  readonly maintenanceMinutes: string
  readonly standardMinutes: string
  readonly actualMinutes: string
  readonly good: string
  readonly scrap: string
  readonly availability: string | null
  readonly performance: string | null
  readonly quality: string | null
  readonly oee: string | null
  readonly utilization: string | null
}
export interface OeeReport {
  /** Dönem bugünü aşamaz */
  readonly from: string
  readonly to: string
  readonly holidaysKnown: boolean
  /** OEE'si düşük olan önce, bilinmeyenler sonda */
  readonly rows: readonly OeeRow[]
}
/** İzin: manufacturing.workcenter.report. Dönemde biten operasyonlar; fason iş merkezleri katılmaz. */
export const RunOee = defineQuery<OeeInput, OeeReport>('manufacturing.run-oee.v1')
