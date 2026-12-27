/** Adaylar: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { LeadDto } from './lead.ts'

/** İzin: crm.lead.export. Bütün kayıtlar. */
export const ExportLeads = defineQuery<Record<string, never>, LeadDto[]>('crm.export-leads.v1')

export type LeadReportId = 'sources'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const LeadReports: ReadonlyArray<{
  readonly id: LeadReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'sources',
    label: 'Kaynak raporu',
    date: 'Açılış tarihi',
    filters: [{ name: 'status', label: 'Durum' }, { name: 'taxOfficeId', label: 'Vergi dairesi' }, { name: 'sourceId', label: 'Kaynak' }, { name: 'campaignId', label: 'Kampanya' }, { name: 'ownerId', label: 'Sahip' }, { name: 'consentMarketing', label: 'Pazarlama rızası' }, { name: 'partnerId', label: 'Cari' }, { name: 'opportunityId', label: 'Fırsat' }, { name: 'stageId', label: 'Fırsat aşaması' }],
    groups: [{ name: 'sourceId', label: 'Kaynak' }, { name: 'campaignId', label: 'Kampanya' }, { name: 'status', label: 'Durum' }, { name: 'month', label: 'Ay' }],
    totals: [],
  },
])

export interface LeadReportInput {
  readonly report: LeadReportId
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
export interface LeadReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly LeadDto[]
  readonly total: ReportTotals
}
/** İzin: crm.lead.report */
export const RunLeadReport = defineQuery<LeadReportInput, LeadReportDto>('crm.run-lead-report.v1')
/** İzin: crm.lead.export. Aynı rapor, CSV için. */
export const ExportLeadReport = defineQuery<LeadReportInput, LeadReportDto>('crm.export-lead-report.v1')
