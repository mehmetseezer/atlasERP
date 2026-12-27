/** Muayeneler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { InspectionDto } from './inspection.ts'

/** İzin: quality.inspection.export. Bütün kayıtlar. */
export const ExportInspections = defineQuery<Record<string, never>, InspectionDto[]>('quality.export-inspections.v1')

export type InspectionReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const InspectionReports: ReadonlyArray<{
  readonly id: InspectionReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Muayene sonuçları',
    date: 'Açılış tarihi',
    filters: [{ name: 'trigger', label: 'Kontrol noktası' }, { name: 'supplierId', label: 'Tedarikçi' }, { name: 'variantId', label: 'Ürün' }, { name: 'planId', label: 'Kontrol planı' }, { name: 'status', label: 'Durum' }],
    groups: [{ name: 'supplierId', label: 'Tedarikçi' }, { name: 'variantId', label: 'Ürün' }, { name: 'planId', label: 'Kontrol planı' }, { name: 'trigger', label: 'Kontrol noktası' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'qtyReceived', label: 'Parti miktarı' }, { name: 'qtyAccepted', label: 'Kabul edilen' }, { name: 'qtyRejected', label: 'Reddedilen' }],
  },
])

export interface InspectionReportInput {
  readonly report: InspectionReportId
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
export interface InspectionReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly InspectionDto[]
  readonly total: ReportTotals
}
/** İzin: quality.inspection.report */
export const RunInspectionReport = defineQuery<InspectionReportInput, InspectionReportDto>('quality.run-inspection-report.v1')
/** İzin: quality.inspection.export. Aynı rapor, CSV için. */
export const ExportInspectionReport = defineQuery<InspectionReportInput, InspectionReportDto>('quality.export-inspection-report.v1')
