/** Bakım iş emirleri: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { WorkOrderDto } from './work-order.ts'

/** İzin: maintenance.work-order.export. Bütün kayıtlar. */
export const ExportWorkOrders = defineQuery<Record<string, never>, WorkOrderDto[]>('maintenance.export-work-orders.v1')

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
    label: 'Bakım maliyeti ve duruş',
    date: 'Planlanan başlangıç',
    filters: [{ name: 'equipmentId', label: 'Ekipman' }, { name: 'type', label: 'Tür' }, { name: 'teamId', label: 'Ekip' }, { name: 'technicianId', label: 'Teknisyen' }, { name: 'failureCodeId', label: 'Arıza kodu' }, { name: 'status', label: 'Durum' }],
    groups: [{ name: 'equipmentId', label: 'Ekipman' }, { name: 'type', label: 'Tür' }, { name: 'teamId', label: 'Ekip' }, { name: 'technicianId', label: 'Teknisyen' }, { name: 'failureCodeId', label: 'Arıza kodu' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'downtimeMinutes', label: 'Duruş (dk)' }, { name: 'laborMinutes', label: 'İşçilik (dk)' }, { name: 'laborCost', label: 'İşçilik maliyeti' }, { name: 'partsCost', label: 'Parça maliyeti' }],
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
/** İzin: maintenance.work-order.report */
export const RunWorkOrderReport = defineQuery<WorkOrderReportInput, WorkOrderReportDto>('maintenance.run-work-order-report.v1')
/** İzin: maintenance.work-order.export. Aynı rapor, CSV için. */
export const ExportWorkOrderReport = defineQuery<WorkOrderReportInput, WorkOrderReportDto>('maintenance.export-work-order-report.v1')
