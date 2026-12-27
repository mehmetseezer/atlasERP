/** Proje masrafları: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { ExpenseDto } from './expense.ts'

/** İzin: project.expense.export. Bütün kayıtlar. */
export const ExportExpenses = defineQuery<Record<string, never>, ExpenseDto[]>('project.export-expenses.v1')

export type ExpenseReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const ExpenseReports: ReadonlyArray<{
  readonly id: ExpenseReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Proje masraf raporu',
    date: 'Tarih',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'projectId', label: 'Proje' }, { name: 'billable', label: 'Müşteriye yansıtılır' }],
    groups: [{ name: 'projectId', label: 'Proje' }, { name: 'billable', label: 'Müşteriye yansıtılır' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'amount', label: 'Tutar (vergi hariç)' }],
  },
])

export interface ExpenseReportInput {
  readonly report: ExpenseReportId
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
export interface ExpenseReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly ExpenseDto[]
  readonly total: ReportTotals
}
/** İzin: project.expense.report */
export const RunExpenseReport = defineQuery<ExpenseReportInput, ExpenseReportDto>('project.run-expense-report.v1')
/** İzin: project.expense.export. Aynı rapor, CSV için. */
export const ExportExpenseReport = defineQuery<ExpenseReportInput, ExpenseReportDto>('project.export-expense-report.v1')
