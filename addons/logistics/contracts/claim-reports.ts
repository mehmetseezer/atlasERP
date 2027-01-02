/** Hasar ve eksik mal: dışa aktarma ve raporlar (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineQuery, type ReportCuts, type ReportGroup, type ReportTotals } from '@atlas/sdk'
import type { ClaimDto } from './claim.ts'

/** İzin: logistics.claim.export. Bütün kayıtlar. */
export const ExportClaims = defineQuery<Record<string, never>, ClaimDto[]>('logistics.export-claims.v1')

export type ClaimReportId = 'losses'
interface Named {
  readonly name: string
  readonly label: string
}
/** Raporların dönem tarihi, ölçütleri, gruplamaları ve toplamları */
export const ClaimReports: ReadonlyArray<{
  readonly id: ClaimReportId
  readonly label: string
  readonly date: string
  readonly filters: readonly Named[]
  readonly groups: readonly Named[]
  readonly totals: readonly Named[]
}> = translated([
  {
    id: 'losses',
    label: 'Hasar raporu',
    date: 'Öğrenildiği gün',
    filters: [{ name: 'kind', label: 'Ne oldu' }, { name: 'liable', label: 'Kim karşılayacak' }],
    groups: [{ name: 'kind', label: 'Ne oldu' }, { name: 'liable', label: 'Kim karşılayacak' }, { name: 'month', label: 'Ay' }],
    totals: [{ name: 'claimAmount', label: 'Müşterinin istediği (TL)' }, { name: 'agreedAmount', label: 'Müşteriye ödenecek (TL)' }, { name: 'recoverAmount', label: 'Karşılanacak tutar (TL)' }],
  },
])

export interface ClaimReportInput {
  readonly report: ClaimReportId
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
export interface ClaimReportDto extends ReportCuts {
  /** Gruplama verilmişse dolu */
  readonly groups: readonly ReportGroup[]
  /** Gruplama verilmemişse dolu */
  readonly records: readonly ClaimDto[]
  readonly total: ReportTotals
}
/** İzin: logistics.claim.report */
export const RunClaimReport = defineQuery<ClaimReportInput, ClaimReportDto>('logistics.run-claim-report.v1')
/** İzin: logistics.claim.export. Aynı rapor, CSV için. */
export const ExportClaimReport = defineQuery<ClaimReportInput, ClaimReportDto>('logistics.export-claim-report.v1')
