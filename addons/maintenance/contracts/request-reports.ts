/** Arıza bildirimleri: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { RequestDto } from './request.ts'

/** İzin: maintenance.request.export. Bütün kayıtlar. */
export const ExportRequests = defineQuery<Record<string, never>, RequestDto[]>('maintenance.export-requests.v1')

export type RequestReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const RequestReports: ReadonlyArray<{
  readonly id: RequestReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Arıza analizi',
    date: 'Açılış tarihi',
    filters: [{ name: 'equipmentId', label: 'Ekipman' }, { name: 'failureCodeId', label: 'Arıza kodu' }, { name: 'priority', label: 'Öncelik' }, { name: 'status', label: 'Durum' }],
    groups: [{ name: 'failureCodeId', label: 'Arıza kodu' }, { name: 'equipmentId', label: 'Ekipman' }, { name: 'priority', label: 'Öncelik' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [],
  },
])

export interface RequestReportInput {
  readonly report: RequestReportId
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
export interface RequestReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly RequestDto[]
  readonly total: ReportTotals
}
/** İzin: maintenance.request.report */
export const RunRequestReport = defineQuery<RequestReportInput, RequestReportDto>('maintenance.run-request-report.v1')
/** İzin: maintenance.request.export. Aynı rapor, CSV için. */
export const ExportRequestReport = defineQuery<RequestReportInput, RequestReportDto>('maintenance.export-request-report.v1')
