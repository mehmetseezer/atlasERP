/** Seferler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { TripDto } from './trip.ts'

/** İzin: logistics.trip.export. Bütün kayıtlar. */
export const ExportTrips = defineQuery<Record<string, never>, TripDto[]>('logistics.export-trips.v1')

export type TripReportId = 'profit'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const TripReports: ReadonlyArray<{
  readonly id: TripReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'profit',
    label: 'Sefer kârlılığı',
    date: 'Çıkış günü',
    filters: [{ name: 'source', label: 'Araç' }, { name: 'carrierId', label: 'Nakliyeci' }, { name: 'vehicleId', label: 'Aracımız' }],
    groups: [{ name: 'source', label: 'Araç' }, { name: 'carrierId', label: 'Nakliyeci' }, { name: 'vehicleId', label: 'Aracımız' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'revenue', label: 'Satış (TL)' }, { name: 'cost', label: 'Maliyet (TL)' }, { name: 'profit', label: 'Kâr (TL)' }],
  },
])

export interface TripReportInput {
  readonly report: TripReportId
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
export interface TripReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly TripDto[]
  readonly total: ReportTotals
}
/** İzin: logistics.trip.report */
export const RunTripReport = defineQuery<TripReportInput, TripReportDto>('logistics.run-trip-report.v1')
/** İzin: logistics.trip.export. Aynı rapor, CSV için. */
export const ExportTripReport = defineQuery<TripReportInput, TripReportDto>('logistics.export-trip-report.v1')
