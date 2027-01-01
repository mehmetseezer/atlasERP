/** İşin müşteriye yansıtılan ek ücretleri (ADR-0077). */
import { translated } from '@atlas/kernel'

/** Müşteriye yansıtılan ek ücretin türü */
export const OrderChargeKindOptions = translated([
  { value: 'waiting', label: 'Bekleme' },
  { value: 'handling', label: 'Hamaliye' },
  { value: 'extra_stop', label: 'Uğrama' },
  { value: 'storage', label: 'Depoda bekleme' },
  { value: 'cancellation', label: 'İptal' },
  { value: 'other', label: 'Diğer' },
] as const)
export type OrderChargeKind = (typeof OrderChargeKindOptions)[number]['value']
export interface OrderCharge {
  readonly kind: OrderChargeKind
  readonly description: string
  readonly amount: string
}
