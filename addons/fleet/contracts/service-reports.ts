/** Servisler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { ServiceDto } from './service.ts'

/** İzin: fleet.service.export. Bütün kayıtlar. */
export const ExportServices = defineQuery<Record<string, never>, ServiceDto[]>('fleet.export-services.v1')

export type ServiceReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const ServiceReports: ReadonlyArray<{
  readonly id: ServiceReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Servis gideri',
    date: 'Tarih',
    filters: [{ name: 'vehicleId', label: 'Araç' }, { name: 'typeId', label: 'Servis türü' }],
    groups: [{ name: 'vehicleId', label: 'Araç' }, { name: 'typeId', label: 'Servis türü' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'cost', label: 'Tutar, KDV dahil (TL)' }],
  },
])

export interface ServiceReportInput {
  readonly report: ServiceReportId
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
export interface ServiceReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly ServiceDto[]
  readonly total: ReportTotals
}
/** İzin: fleet.service.report */
export const RunServiceReport = defineQuery<ServiceReportInput, ServiceReportDto>('fleet.run-service-report.v1')
/** İzin: fleet.service.export. Aynı rapor, CSV için. */
export const ExportServiceReport = defineQuery<ServiceReportInput, ServiceReportDto>('fleet.export-service-report.v1')
