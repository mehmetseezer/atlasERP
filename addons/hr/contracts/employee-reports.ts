/** Personeller: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { EmployeeDto } from './employee.ts'

/** İzin: hr.employee.export. Bütün kayıtlar. */
export const ExportEmployees = defineQuery<Record<string, never>, EmployeeDto[]>('hr.export-employees.v1')

export type EmployeeReportId = 'headcount'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const EmployeeReports: ReadonlyArray<{
  readonly id: EmployeeReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'headcount',
    label: 'Personel raporu',
    date: 'İşe giriş tarihi',
    filters: [{ name: 'stage', label: 'Durum' }, { name: 'departmentId', label: 'Departman' }, { name: 'positionId', label: 'Pozisyon' }, { name: 'managerId', label: 'Yönetici' }],
    groups: [{ name: 'departmentId', label: 'Departman' }, { name: 'positionId', label: 'Pozisyon' }, { name: 'stage', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [],
  },
])

export interface EmployeeReportInput {
  readonly report: EmployeeReportId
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
export interface EmployeeReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly EmployeeDto[]
  readonly total: ReportTotals
}
/** İzin: hr.employee.report */
export const RunEmployeeReport = defineQuery<EmployeeReportInput, EmployeeReportDto>('hr.run-employee-report.v1')
/** İzin: hr.employee.export. Aynı rapor, CSV için. */
export const ExportEmployeeReport = defineQuery<EmployeeReportInput, EmployeeReportDto>('hr.export-employee-report.v1')
