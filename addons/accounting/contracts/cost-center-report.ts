/** Masraf merkezi raporu. İzin: accounting.report.read */
import { defineQuery } from '@atlas/sdk'
import type { ReportRangeInput } from './reports.ts'

export interface CostCenterReportRowDto {
  /** null: masraf merkezi yazılmamış giderler */
  readonly costCenterId: string | null
  readonly code: string
  readonly name: string
  readonly type: string
  readonly depth: number
  /** Doğrudan bu merkeze yazılan */
  readonly own: string
  /** Alt merkezlerle birlikte */
  readonly total: string
  /** Doğrudan yazılan giderin hesap dağılımı */
  readonly accounts: ReadonlyArray<{ readonly code: string; readonly name: string; readonly amount: string }>
}
export interface CostCenterReportDto {
  readonly from: string
  readonly to: string
  readonly openingMissing: boolean
  readonly rows: readonly CostCenterReportRowDto[]
  readonly total: string
}
/** Gider hesaplarının (7/A 710–780, 7/B 790–797 ve 6'lı giderler) aralıktaki borç eksi alacak tutarı, merkeze göre. */
export const GetCostCenterReport = defineQuery<
  ReportRangeInput & { readonly costCenterId?: string },
  CostCenterReportDto
>('accounting.get-cost-center-report.v1')
