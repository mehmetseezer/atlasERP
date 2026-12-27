/** Görevler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { TaskDto } from './task.ts'

/** İzin: project.task.export. Bütün kayıtlar. */
export const ExportTasks = defineQuery<Record<string, never>, TaskDto[]>('project.export-tasks.v1')

export type TaskReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const TaskReports: ReadonlyArray<{
  readonly id: TaskReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Görev raporu',
    date: 'Termin',
    filters: [{ name: 'projectId', label: 'Proje' }, { name: 'assigneeId', label: 'Atanan' }, { name: 'statusId', label: 'Durum' }, { name: 'priority', label: 'Öncelik' }],
    groups: [{ name: 'projectId', label: 'Proje' }, { name: 'assigneeId', label: 'Atanan' }, { name: 'statusId', label: 'Durum' }, { name: 'priority', label: 'Öncelik' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'estimateHours', label: 'Tahmini süre (saat)' }],
  },
])

export interface TaskReportInput {
  readonly report: TaskReportId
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
export interface TaskReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly TaskDto[]
  readonly total: ReportTotals
}
/** İzin: project.task.report */
export const RunTaskReport = defineQuery<TaskReportInput, TaskReportDto>('project.run-task-report.v1')
/** İzin: project.task.export. Aynı rapor, CSV için. */
export const ExportTaskReport = defineQuery<TaskReportInput, TaskReportDto>('project.export-task-report.v1')
