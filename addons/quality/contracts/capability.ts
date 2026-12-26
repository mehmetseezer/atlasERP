/** Süreç yeterliliği (Cp, Cpk, Ppk) raporu. */
import { defineQuery } from '@atlas/sdk'

export interface CapabilityInput {
  /** Karar tarihi, YYYY-AA-GG; iki gün de dahil */
  readonly from: string
  readonly to: string
  readonly variantId?: string
}
/** Ölçüler özelliğin biriminde. Yetersiz veri ya da sıfır sapmada oranlar null. */
export interface CapabilityRow {
  readonly variantId: string
  readonly characteristic: string
  readonly unit: string
  readonly lowerLimit: string | null
  readonly upperLimit: string | null
  readonly inspections: number
  readonly count: number
  readonly mean: string
  readonly min: string
  readonly max: string
  readonly deviation: string | null
  readonly cp: string | null
  readonly cpk: string | null
  readonly ppk: string | null
  readonly outside: number
}
/** İzin: quality.inspection.report. Ürün ve ölçüm özelliği başına bir satır; Cpk'sı düşük olan önce. */
export const RunCapability = defineQuery<CapabilityInput, CapabilityRow[]>('quality.run-capability.v1')
