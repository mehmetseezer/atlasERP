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

/** Gideri kimin ödediği */
export const TripLinePaidByOptions = translated([
  { value: 'company', label: 'Şirket ödedi' },
  { value: 'driver', label: 'Şoför, avansından' },
  { value: 'carrier', label: 'Nakliyecinin faturasında' },
] as const)
export type TripLinePaidBy = (typeof TripLinePaidByOptions)[number]['value']

export interface TripLineDto {
  readonly id: string
  readonly sequence: number
  readonly kind: TripLineKind
  readonly description: string
  readonly amount: string
  readonly paidBy: TripLinePaidBy
}

export interface TripLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly kind: TripLineKind
  readonly description?: string
  readonly amount: string
  /** Verilmezse şirket ödemiştir */
  readonly paidBy?: TripLinePaidBy
}
