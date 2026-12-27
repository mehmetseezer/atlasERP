/** DÖF kayıtları: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { CapaDto } from './capa.ts'

/** İzin: quality.capa.export. Bütün kayıtlar. */
export const ExportCapas = defineQuery<Record<string, never>, CapaDto[]>('quality.export-capas.v1')

export type CapaReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const CapaReports: ReadonlyArray<{
  readonly id: CapaReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'DÖF durumu',
    date: 'Açılış tarihi',
    filters: [{ name: 'type', label: 'Tür' }, { name: 'ownerId', label: 'Sorumlu' }, { name: 'effective', label: 'Etkinlik' }, { name: 'status', label: 'Durum' }],
    groups: [{ name: 'ownerId', label: 'Sorumlu' }, { name: 'type', label: 'Tür' }, { name: 'status', label: 'Durum' }, { name: 'effective', label: 'Etkinlik' }, { name: 'month', label: 'Ay' }],
    totals: [],
  },
])

export interface CapaReportInput {
  readonly report: CapaReportId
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
export interface CapaReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly CapaDto[]
  readonly total: ReportTotals
}
/** İzin: quality.capa.report */
export const RunCapaReport = defineQuery<CapaReportInput, CapaReportDto>('quality.run-capa-report.v1')
/** İzin: quality.capa.export. Aynı rapor, CSV için. */
export const ExportCapaReport = defineQuery<CapaReportInput, CapaReportDto>('quality.export-capa-report.v1')
