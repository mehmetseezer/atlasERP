/** Biletler: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { TicketDto } from './ticket.ts'

/** İzin: helpdesk.ticket.export. Bütün kayıtlar. */
export const ExportTickets = defineQuery<Record<string, never>, TicketDto[]>('helpdesk.export-tickets.v1')

export type TicketReportId = 'summary'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const TicketReports: ReadonlyArray<{
  readonly id: TicketReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'summary',
    label: 'Bilet raporu',
    date: 'Açılış tarihi',
    filters: [{ name: 'channel', label: 'Kanal' }, { name: 'categoryId', label: 'Kategori' }, { name: 'teamId', label: 'Ekip' }, { name: 'assigneeId', label: 'Atanan' }, { name: 'priority', label: 'Öncelik' }, { name: 'status', label: 'Durum' }, { name: 'partnerId', label: 'Müşteri' }],
    groups: [{ name: 'channel', label: 'Kanal' }, { name: 'categoryId', label: 'Kategori' }, { name: 'teamId', label: 'Ekip' }, { name: 'assigneeId', label: 'Atanan' }, { name: 'priority', label: 'Öncelik' }, { name: 'status', label: 'Durum' }, { name: 'partnerId', label: 'Müşteri' }, { name: 'month', label: 'Ay' }],
    totals: [],
  },
])

export interface TicketReportInput {
  readonly report: TicketReportId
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
export interface TicketReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly TicketDto[]
  readonly total: ReportTotals
}
/** İzin: helpdesk.ticket.report */
export const RunTicketReport = defineQuery<TicketReportInput, TicketReportDto>('helpdesk.run-ticket-report.v1')
/** İzin: helpdesk.ticket.export. Aynı rapor, CSV için. */
export const ExportTicketReport = defineQuery<TicketReportInput, TicketReportDto>('helpdesk.export-ticket-report.v1')
