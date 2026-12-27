/** İstihdam dönemleri: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { EmploymentDto } from './employment.ts'

/** İzin: hr.employment.export. Bütün kayıtlar. */
export const ExportEmployments = defineQuery<Record<string, never>, EmploymentDto[]>('hr.export-employments.v1')

export type EmploymentReportId = 'turnover'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const EmploymentReports: ReadonlyArray<{
  readonly id: EmploymentReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'turnover',
    label: 'Giriş ve çıkış raporu',
    date: 'İşe giriş tarihi',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'departmentId', label: 'Departman' }, { name: 'positionId', label: 'Pozisyon' }, { name: 'terminationCodeId', label: 'Çıkış nedeni' }],
    groups: [{ name: 'departmentId', label: 'Departman' }, { name: 'positionId', label: 'Pozisyon' }, { name: 'terminationCodeId', label: 'Çıkış nedeni' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [],
  },
])

export interface EmploymentReportInput {
  readonly report: EmploymentReportId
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
export interface EmploymentReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly EmploymentDto[]
  readonly total: ReportTotals
}
/** İzin: hr.employment.report */
export const RunEmploymentReport = defineQuery<EmploymentReportInput, EmploymentReportDto>('hr.run-employment-report.v1')
/** İzin: hr.employment.export. Aynı rapor, CSV için. */
export const ExportEmploymentReport = defineQuery<EmploymentReportInput, EmploymentReportDto>('hr.export-employment-report.v1')
