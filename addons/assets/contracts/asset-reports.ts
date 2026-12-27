/** Sabit kıymetler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { AssetDto } from './asset.ts'

/** İzin: assets.asset.export. Bütün kayıtlar. */
export const ExportAssets = defineQuery<Record<string, never>, AssetDto[]>('assets.export-assets.v1')

export type AssetReportId = 'list'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const AssetReports: ReadonlyArray<{
  readonly id: AssetReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'list',
    label: 'Sabit kıymet listesi',
    date: 'Edinim tarihi',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'classId', label: 'Sınıf' }, { name: 'locationId', label: 'Yer' }, { name: 'custodianUserId', label: 'Sorumlu' }],
    groups: [{ name: 'classId', label: 'Sınıf' }, { name: 'locationId', label: 'Yer' }, { name: 'custodianUserId', label: 'Sorumlu' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'acquisitionCost', label: 'Edinim bedeli (TL)' }],
  },
])

export interface AssetReportInput {
  readonly report: AssetReportId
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
export interface AssetReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly AssetDto[]
  readonly total: ReportTotals
}
/** İzin: assets.asset.report */
export const RunAssetReport = defineQuery<AssetReportInput, AssetReportDto>('assets.run-asset-report.v1')
/** İzin: assets.asset.export. Aynı rapor, CSV için. */
export const ExportAssetReport = defineQuery<AssetReportInput, AssetReportDto>('assets.export-asset-report.v1')
