/** Zaman kayıtları: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { TimesheetDto } from './timesheet.ts'

/** İzin: project.timesheet.export. Bütün kayıtlar. */
export const ExportTimesheets = defineQuery<Record<string, never>, TimesheetDto[]>('project.export-timesheets.v1')

export type TimesheetReportId = 'time'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const TimesheetReports: ReadonlyArray<{
  readonly id: TimesheetReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'time',
    label: 'Zaman raporu',
    date: 'Tarih',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'projectId', label: 'Proje' }, { name: 'userId', label: 'Kişi' }, { name: 'billable', label: 'Faturalanabilir' }],
    groups: [{ name: 'userId', label: 'Kişi' }, { name: 'projectId', label: 'Proje' }, { name: 'billable', label: 'Faturalanabilir' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'hours', label: 'Süre (saat)' }],
  },
])

export interface TimesheetReportInput {
  readonly report: TimesheetReportId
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
export interface TimesheetReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly TimesheetDto[]
  readonly total: ReportTotals
}
/** İzin: project.timesheet.report */
export const RunTimesheetReport = defineQuery<TimesheetReportInput, TimesheetReportDto>('project.run-timesheet-report.v1')
/** İzin: project.timesheet.export. Aynı rapor, CSV için. */
export const ExportTimesheetReport = defineQuery<TimesheetReportInput, TimesheetReportDto>('project.export-timesheet-report.v1')
