/** Aktiviteler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { ActivityDto } from './activity.ts'

/** İzin: crm.activity.export. Bütün kayıtlar. */
export const ExportActivities = defineQuery<Record<string, never>, ActivityDto[]>('crm.export-activities.v1')

export type ActivityReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const ActivityReports: ReadonlyArray<{
  readonly id: ActivityReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Aktivite raporu',
    date: 'Tarih',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'kind', label: 'Tür' }, { name: 'ownerId', label: 'Sahip' }, { name: 'opportunityId', label: 'Fırsat' }, { name: 'leadId', label: 'Aday' }],
    groups: [{ name: 'ownerId', label: 'Sahip' }, { name: 'kind', label: 'Tür' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'durationMin', label: 'Süre (dk)' }],
  },
])

export interface ActivityReportInput {
  readonly report: ActivityReportId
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
export interface ActivityReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly ActivityDto[]
  readonly total: ReportTotals
}
/** İzin: crm.activity.report */
export const RunActivityReport = defineQuery<ActivityReportInput, ActivityReportDto>('crm.run-activity-report.v1')
/** İzin: crm.activity.export. Aynı rapor, CSV için. */
export const ExportActivityReport = defineQuery<ActivityReportInput, ActivityReportDto>('crm.export-activity-report.v1')
