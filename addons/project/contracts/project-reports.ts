/** Projeler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { ProjectDto } from './project.ts'

/** İzin: project.project.export. Bütün kayıtlar. */
export const ExportProjects = defineQuery<Record<string, never>, ProjectDto[]>('project.export-projects.v1')

export type ProjectReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const ProjectReports: ReadonlyArray<{
  readonly id: ProjectReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Proje raporu',
    date: 'Başlangıç',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'partnerId', label: 'Müşteri' }, { name: 'billingType', label: 'Sözleşme türü' }, { name: 'managerUserId', label: 'Proje yöneticisi' }],
    groups: [{ name: 'partnerId', label: 'Müşteri' }, { name: 'managerUserId', label: 'Proje yöneticisi' }, { name: 'billingType', label: 'Sözleşme türü' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'budgetHours', label: 'Bütçe (saat)' }],
  },
])

export interface ProjectReportInput {
  readonly report: ProjectReportId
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
export interface ProjectReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly ProjectDto[]
  readonly total: ReportTotals
}
/** İzin: project.project.report */
export const RunProjectReport = defineQuery<ProjectReportInput, ProjectReportDto>('project.run-project-report.v1')
/** İzin: project.project.export. Aynı rapor, CSV için. */
export const ExportProjectReport = defineQuery<ProjectReportInput, ProjectReportDto>('project.export-project-report.v1')
