/** Kontrol planı satırı sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'

/** Tür seçenekleri */
export const PlanLineKindOptions = translated([
  { value: 'measure', label: 'Ölçüm' },
  { value: 'pass_fail', label: 'Uygun / uygun değil' },
  { value: 'select', label: 'Seçim' },
] as const)
export type PlanLineKind = (typeof PlanLineKindOptions)[number]['value']

export interface PlanLineDto {
  readonly id: string
  readonly sequence: number
  readonly name: string
  readonly kind: PlanLineKind
  readonly unit: string
  readonly nominal: string | null
  readonly lowerLimit: string | null
  readonly upperLimit: string | null
  readonly choices: string
  readonly accepted: string
  readonly critical: boolean
}

export interface PlanLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly name: string
  readonly kind: PlanLineKind
  readonly unit?: string
  readonly nominal?: string
  readonly lowerLimit?: string
  readonly upperLimit?: string
  readonly choices?: string
  readonly accepted?: string
  readonly critical?: boolean
}
