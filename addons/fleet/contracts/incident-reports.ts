/** Hasar ve cezalar: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { IncidentDto } from './incident.ts'

/** İzin: fleet.incident.export. Bütün kayıtlar. */
export const ExportIncidents = defineQuery<Record<string, never>, IncidentDto[]>('fleet.export-incidents.v1')

export type IncidentReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const IncidentReports: ReadonlyArray<{
  readonly id: IncidentReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Hasar ve ceza raporu',
    date: 'Tarih',
    filters: [{ name: 'vehicleId', label: 'Araç' }, { name: 'type', label: 'Tür' }, { name: 'driverId', label: 'Sürücü' }, { name: 'chargedToDriver', label: 'Sürücüye yansıtılacak' }],
    groups: [{ name: 'type', label: 'Tür' }, { name: 'vehicleId', label: 'Araç' }, { name: 'driverId', label: 'Sürücü' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'amount', label: 'Tutar (TL)' }],
  },
])

export interface IncidentReportInput {
  readonly report: IncidentReportId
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
export interface IncidentReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly IncidentDto[]
  readonly total: ReportTotals
}
/** İzin: fleet.incident.report */
export const RunIncidentReport = defineQuery<IncidentReportInput, IncidentReportDto>('fleet.run-incident-report.v1')
/** İzin: fleet.incident.export. Aynı rapor, CSV için. */
export const ExportIncidentReport = defineQuery<IncidentReportInput, IncidentReportDto>('fleet.export-incident-report.v1')
