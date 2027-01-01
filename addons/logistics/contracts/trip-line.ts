/** Sefer satırı sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'

/** Gider seçenekleri */
export const TripLineKindOptions = translated([
  { value: 'fuel', label: 'Yakıt' },
  { value: 'toll', label: 'Otoyol ve köprü' },
  { value: 'allowance', label: 'Şoför yevmiyesi' },
  { value: 'handling', label: 'Hamaliye' },
  { value: 'waiting', label: 'Bekleme' },
  { value: 'other', label: 'Diğer' },
] as const)
export type TripLineKind = (typeof TripLineKindOptions)[number]['value']

export interface TripLineDto {
  readonly id: string
  readonly sequence: number
  readonly kind: TripLineKind
  readonly description: string
  readonly amount: string
}

export interface TripLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly kind: TripLineKind
  readonly description?: string
  readonly amount: string
}
