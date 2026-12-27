/** Yakıt kayıtları: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { FuelLogDto } from './fuel-log.ts'

/** İzin: fleet.fuel-log.export. Bütün kayıtlar. */
export const ExportFuelLogs = defineQuery<Record<string, never>, FuelLogDto[]>('fleet.export-fuel-logs.v1')

export type FuelLogReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const FuelLogReports: ReadonlyArray<{
  readonly id: FuelLogReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Yakıt gideri',
    date: 'Tarih',
    filters: [{ name: 'vehicleId', label: 'Araç' }, { name: 'driverId', label: 'Sürücü' }],
    groups: [{ name: 'vehicleId', label: 'Araç' }, { name: 'driverId', label: 'Sürücü' }, { name: 'station', label: 'İstasyon' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'liters', label: 'Miktar (litre, elektrikte kWh)' }, { name: 'amount', label: 'Tutar, KDV dahil (TL)' }],
  },
])

export interface FuelLogReportInput {
  readonly report: FuelLogReportId
  /** YYYY-AA-GG; verilirse tarihi boş kayıtlar sayılmaz */
  readonly from?: string
  readonly to?: string
  /** Verilmezse kayıtlar tek tek listelenir */
  readonly group?: string
  /** Grafikte seriler; gruplamayla birlikte verilir */
  readonly split?: string
  /** Ölçüt adı → değer */
  readonly filters?: Readonly<Record<string, string>>
}
/** `cells` ve `panels` grafikler içindir. */
export interface FuelLogReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly FuelLogDto[]
  readonly total: ReportTotals
}
/** İzin: fleet.fuel-log.report */
export const RunFuelLogReport = defineQuery<FuelLogReportInput, FuelLogReportDto>('fleet.run-fuel-log-report.v1')
/** İzin: fleet.fuel-log.export. Aynı rapor, CSV için. */
export const ExportFuelLogReport = defineQuery<FuelLogReportInput, FuelLogReportDto>('fleet.export-fuel-log-report.v1')
