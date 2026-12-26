/** Kartın bugünkü değeri ve başına gelenler (elle yazıldı). */
import { defineQuery } from '@atlas/sdk'

export type AssetEventType = 'improvement' | 'revaluation' | 'transfer' | 'disposal'
export interface AssetEventDto {
  readonly id: string
  readonly type: AssetEventType
  readonly date: string
  readonly sourceId: string
  readonly sourceNo: string
  readonly costDelta: string | null
  readonly accumulatedDelta: string | null
  readonly rate: string | null
  readonly fromLocationId: string | null
  readonly toLocationId: string | null
  readonly fromCustodianId: string | null
  readonly toCustodianId: string | null
  readonly fromCostCenter: string
  readonly toCostCenter: string
  readonly note: string
}
export interface AssetValuesDto {
  /** Edinim bedeli, değer artışları ve yeniden değerleme farkı */
  readonly cost: string
  readonly accumulated: string
  readonly bookValue: string
  /** En yeni önce */
  readonly events: readonly AssetEventDto[]
}
/** İzin: assets.asset.read */
export const GetAssetValues = defineQuery<{ readonly id: string }, AssetValuesDto>('assets.get-asset-values.v1')

export interface RevaluationLineDto {
  readonly assetId: string
  readonly code: string
  readonly name: string
  readonly cost: string
  readonly accumulated: string
  readonly costIncrease: string
  readonly accumulatedIncrease: string
}
/** İzin: assets.revaluation.read. Kesinleşmiş değerlemenin satırları; taslakta değerlenecek kıymetler. */
export const GetRevaluationLines = defineQuery<{ readonly id: string }, RevaluationLineDto[]>('assets.get-revaluation-lines.v1')
