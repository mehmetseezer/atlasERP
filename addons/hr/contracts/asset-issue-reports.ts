/** Zimmetler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { AssetIssueDto } from './asset-issue.ts'

/** İzin: hr.asset-issue.export. Bütün kayıtlar. */
export const ExportAssetIssues = defineQuery<Record<string, never>, AssetIssueDto[]>('hr.export-asset-issues.v1')

export type AssetIssueReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const AssetIssueReports: ReadonlyArray<{
  readonly id: AssetIssueReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Zimmet listesi',
    date: 'Teslim tarihi',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'employeeId', label: 'Personel' }, { name: 'category', label: 'Tür' }],
    groups: [{ name: 'employeeId', label: 'Personel' }, { name: 'category', label: 'Tür' }, { name: 'status', label: 'Durum' }],
    totals: [],
  },
])

export interface AssetIssueReportInput {
  readonly report: AssetIssueReportId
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
export interface AssetIssueReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly AssetIssueDto[]
  readonly total: ReportTotals
}
/** İzin: hr.asset-issue.report */
export const RunAssetIssueReport = defineQuery<AssetIssueReportInput, AssetIssueReportDto>('hr.run-asset-issue-report.v1')
/** İzin: hr.asset-issue.export. Aynı rapor, CSV için. */
export const ExportAssetIssueReport = defineQuery<AssetIssueReportInput, AssetIssueReportDto>('hr.export-asset-issue-report.v1')
