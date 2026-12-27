/** Uygunsuzluklar: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { NcrDto } from './ncr.ts'

/** İzin: quality.ncr.export. Bütün kayıtlar. */
export const ExportNcrs = defineQuery<Record<string, never>, NcrDto[]>('quality.export-ncrs.v1')

export type NcrReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const NcrReports: ReadonlyArray<{
  readonly id: NcrReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Uygunsuzluk maliyeti ve Pareto',
    date: 'Açılış tarihi',
    filters: [{ name: 'typeId', label: 'Uygunsuzluk türü' }, { name: 'sourceType', label: 'Kaynak' }, { name: 'severity', label: 'Önem' }, { name: 'supplierId', label: 'Tedarikçi' }, { name: 'variantId', label: 'Ürün' }, { name: 'disposition', label: 'Karar' }, { name: 'status', label: 'Durum' }],
    groups: [{ name: 'typeId', label: 'Uygunsuzluk türü' }, { name: 'supplierId', label: 'Tedarikçi' }, { name: 'variantId', label: 'Ürün' }, { name: 'sourceType', label: 'Kaynak' }, { name: 'severity', label: 'Önem' }, { name: 'disposition', label: 'Karar' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'qty', label: 'Miktar' }, { name: 'cost', label: 'Maliyet' }],
  },
])

export interface NcrReportInput {
  readonly report: NcrReportId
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
export interface NcrReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly NcrDto[]
  readonly total: ReportTotals
}
/** İzin: quality.ncr.report */
export const RunNcrReport = defineQuery<NcrReportInput, NcrReportDto>('quality.run-ncr-report.v1')
/** İzin: quality.ncr.export. Aynı rapor, CSV için. */
export const ExportNcrReport = defineQuery<NcrReportInput, NcrReportDto>('quality.export-ncr-report.v1')
