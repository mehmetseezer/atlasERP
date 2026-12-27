/** İş emirleri: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { WorkOrderDto } from './work-order.ts'

/** İzin: manufacturing.work-order.export. Bütün kayıtlar. */
export const ExportWorkOrders = defineQuery<Record<string, never>, WorkOrderDto[]>('manufacturing.export-work-orders.v1')

export type WorkOrderReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const WorkOrderReports: ReadonlyArray<{
  readonly id: WorkOrderReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'İş emri raporu',
    date: 'Termin',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'variantId', label: 'Mamul' }, { name: 'warehouseId', label: 'Depo' }, { name: 'source', label: 'Kaynak' }],
    groups: [{ name: 'variantId', label: 'Mamul' }, { name: 'status', label: 'Durum' }, { name: 'warehouseId', label: 'Depo' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'qtyPlanned', label: 'Planlanan miktar' }, { name: 'qtyProduced', label: 'Üretilen' }, { name: 'qtyScrapped', label: 'Fire' }],
  },
])

export interface WorkOrderReportInput {
  readonly report: WorkOrderReportId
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
export interface WorkOrderReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly WorkOrderDto[]
  readonly total: ReportTotals
}
/** İzin: manufacturing.work-order.report */
export const RunWorkOrderReport = defineQuery<WorkOrderReportInput, WorkOrderReportDto>('manufacturing.run-work-order-report.v1')
/** İzin: manufacturing.work-order.export. Aynı rapor, CSV için. */
export const ExportWorkOrderReport = defineQuery<WorkOrderReportInput, WorkOrderReportDto>('manufacturing.export-work-order-report.v1')
