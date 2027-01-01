/** Taşıma işleri: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { OrderDto } from './order.ts'

/** İzin: logistics.order.export. Bütün kayıtlar. */
export const ExportOrders = defineQuery<Record<string, never>, OrderDto[]>('logistics.export-orders.v1')

export type OrderReportId = 'customers'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const OrderReports: ReadonlyArray<{
  readonly id: OrderReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'customers',
    label: 'Müşteri kârlılığı',
    date: 'Yükleme günü',
    filters: [{ name: 'customerId', label: 'Müşteri' }, { name: 'loadType', label: 'Yükleme şekli' }],
    groups: [{ name: 'customerId', label: 'Müşteri' }, { name: 'month', label: 'Ay' }, { name: 'loadPlace', label: 'Yükleme yeri' }, { name: 'unloadPlace', label: 'Teslim yeri' }],
    totals: [{ name: 'saleAmount', label: 'Müşteriye satış (KDV hariç, TL)' }, { name: 'cost', label: 'Maliyet payı (TL)' }, { name: 'profit', label: 'Kâr (TL)' }],
  },
])

export interface OrderReportInput {
  readonly report: OrderReportId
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
export interface OrderReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly OrderDto[]
  readonly total: ReportTotals
}
/** İzin: logistics.order.report */
export const RunOrderReport = defineQuery<OrderReportInput, OrderReportDto>('logistics.run-order-report.v1')
/** İzin: logistics.order.export. Aynı rapor, CSV için. */
export const ExportOrderReport = defineQuery<OrderReportInput, OrderReportDto>('logistics.export-order-report.v1')
