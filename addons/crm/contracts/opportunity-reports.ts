/** Fırsatlar: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { OpportunityDto } from './opportunity.ts'

/** İzin: crm.opportunity.export. Bütün kayıtlar. */
export const ExportOpportunities = defineQuery<Record<string, never>, OpportunityDto[]>('crm.export-opportunities.v1')

export type OpportunityReportId = 'pipeline' | 'lost'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const OpportunityReports: ReadonlyArray<{
  readonly id: OpportunityReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'pipeline',
    label: 'Huni raporu',
    date: 'Beklenen kapanış',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'partnerId', label: 'Cari' }, { name: 'stageId', label: 'Aşama' }, { name: 'ownerId', label: 'Sahip' }, { name: 'campaignId', label: 'Kampanya' }, { name: 'quotationId', label: 'Teklif' }, { name: 'lostReasonId', label: 'Kayıp nedeni' }],
    groups: [{ name: 'stageId', label: 'Aşama' }, { name: 'ownerId', label: 'Sahip' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'expectedRevenue', label: 'Beklenen gelir' }, { name: 'weightedRevenue', label: 'Ağırlıklı gelir' }],
  },
  {
    id: 'lost',
    label: 'Kayıp analizi',
    date: 'Beklenen kapanış',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'lostReasonId', label: 'Kayıp nedeni' }, { name: 'ownerId', label: 'Sahip' }],
    groups: [{ name: 'lostReasonId', label: 'Kayıp nedeni' }, { name: 'campaignId', label: 'Kampanya' }],
    totals: [{ name: 'expectedRevenue', label: 'Beklenen gelir' }],
  },
])

export interface OpportunityReportInput {
  readonly report: OpportunityReportId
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
export interface OpportunityReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly OpportunityDto[]
  readonly total: ReportTotals
}
/** İzin: crm.opportunity.report */
export const RunOpportunityReport = defineQuery<OpportunityReportInput, OpportunityReportDto>('crm.run-opportunity-report.v1')
/** İzin: crm.opportunity.export. Aynı rapor, CSV için. */
export const ExportOpportunityReport = defineQuery<OpportunityReportInput, OpportunityReportDto>('crm.export-opportunity-report.v1')
