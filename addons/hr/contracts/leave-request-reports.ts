/** İzin talepleri: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { LeaveRequestDto } from './leave-request.ts'

/** İzin: hr.leave-request.export. Bütün kayıtlar. */
export const ExportLeaveRequests = defineQuery<Record<string, never>, LeaveRequestDto[]>('hr.export-leave-requests.v1')

export type LeaveRequestReportId = 'usage'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const LeaveRequestReports: ReadonlyArray<{
  readonly id: LeaveRequestReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'usage',
    label: 'İzin kullanımı',
    date: 'Başlangıç',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'employeeId', label: 'Personel' }, { name: 'typeId', label: 'İzin türü' }],
    groups: [{ name: 'employeeId', label: 'Personel' }, { name: 'typeId', label: 'İzin türü' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'days', label: 'İzin günü' }],
  },
])

export interface LeaveRequestReportInput {
  readonly report: LeaveRequestReportId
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
export interface LeaveRequestReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly LeaveRequestDto[]
  readonly total: ReportTotals
}
/** İzin: hr.leave-request.report */
export const RunLeaveRequestReport = defineQuery<LeaveRequestReportInput, LeaveRequestReportDto>('hr.run-leave-request-report.v1')
/** İzin: hr.leave-request.export. Aynı rapor, CSV için. */
export const ExportLeaveRequestReport = defineQuery<LeaveRequestReportInput, LeaveRequestReportDto>('hr.export-leave-request-report.v1')
