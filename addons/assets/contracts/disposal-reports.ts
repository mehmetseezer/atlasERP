/** Elden çıkarmalar: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { DisposalDto } from './disposal.ts'

/** İzin: assets.disposal.export. Bütün kayıtlar. */
export const ExportDisposals = defineQuery<Record<string, never>, DisposalDto[]>('assets.export-disposals.v1')

export type DisposalReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const DisposalReports: ReadonlyArray<{
  readonly id: DisposalReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Elden çıkarma raporu',
    date: 'Tarih',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'assetId', label: 'Sabit kıymet' }, { name: 'kind', label: 'Tür' }],
    groups: [{ name: 'kind', label: 'Tür' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'saleAmount', label: 'Satış bedeli (KDV hariç, TL)' }, { name: 'cost', label: 'Edinim bedeli (TL)' }, { name: 'accumulated', label: 'Birikmiş amortisman (TL)' }],
  },
])

export interface DisposalReportInput {
  readonly report: DisposalReportId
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
export interface DisposalReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly DisposalDto[]
  readonly total: ReportTotals
}
/** İzin: assets.disposal.report */
export const RunDisposalReport = defineQuery<DisposalReportInput, DisposalReportDto>('assets.run-disposal-report.v1')
/** İzin: assets.disposal.export. Aynı rapor, CSV için. */
export const ExportDisposalReport = defineQuery<DisposalReportInput, DisposalReportDto>('assets.export-disposal-report.v1')
