/** Atölye ekranı (ADR-0018): açık operasyonlar, operatörün tanınması ve barkod okutma. İşlemler production.ts komutlarıdır. */
import { defineQuery } from '@atlas/sdk'
import type { OperationStatus } from './production.ts'

export interface ShopfloorOperatorDto {
  readonly id: string
  readonly code: string
  readonly name: string
}
export interface ShopfloorJobDto {
  readonly workOrderId: string
  readonly number: string
  readonly productName: string
  readonly qtyPlanned: string
  readonly uomCode: string
  readonly plannedEnd: string | null
  readonly sequence: number
  readonly operationName: string
  readonly workcenterName: string
  readonly workcenterStopped: boolean
  readonly status: OperationStatus
  readonly operatorName: string
}
export interface ShopfloorDto {
  /** `badge`: işlem yapmadan önce operatör kartını okutur */
  readonly signIn: 'user' | 'badge'
  readonly workcenters: ReadonlyArray<{ readonly id: string; readonly name: string }>
  /** Önce süren ve duraklatılan, sonra başlatılabilecek operasyonlar */
  readonly jobs: readonly ShopfloorJobDto[]
}
/** İzin: manufacturing.shopfloor.operate. Serbest ve üretimdeki iş emirlerinin iç operasyonları. */
export const GetShopfloor = defineQuery<{ readonly workcenterId?: string }, ShopfloorDto>('manufacturing.get-shopfloor.v1')
/** İzin: manufacturing.shopfloor.operate. Etkin değilse null. */
export const GetShopfloorOperator = defineQuery<{ readonly id: string }, ShopfloorOperatorDto | null>('manufacturing.get-shopfloor-operator.v1')

export type ShopfloorScanDto =
  | { readonly kind: 'operator'; readonly operator: ShopfloorOperatorDto }
  | { readonly kind: 'work-order'; readonly workOrderId: string }
  /** Açık iş emrinin malzemesi */
  | { readonly kind: 'material'; readonly materialId: string }
/** İzin: manufacturing.shopfloor.operate. Sırasıyla operatör kartı, iş emri numarası, malzeme kodu ya da barkodu; tanınmazsa null. */
export const ResolveShopfloorScan = defineQuery<{ readonly code: string; readonly workOrderId?: string }, ShopfloorScanDto | null>('manufacturing.resolve-shopfloor-scan.v1')
