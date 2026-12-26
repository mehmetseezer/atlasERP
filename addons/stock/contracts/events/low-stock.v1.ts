/**
 * stock.low-stock.v1: ürünün depodaki kullanılabilir miktarı kritik seviyeye düştü. Kritik seviye yeniden sipariş
 * kuralının en az miktarıdır; kuralı olmayan üründe sıfırdır (çıkış sonrası kullanılabilir ≤ 0).
 */
import { defineEvent } from '@atlas/sdk'
import { decimal, obj, text } from './parse.ts'

export interface LowStockV1Payload {
  readonly variantId: string
  readonly warehouseId: string
  /** Stok biriminde, ölçek 3 */
  readonly onHand: string
  readonly available: string
  /** Kritik seviye: kuralın en az miktarı, kural yoksa 0 */
  readonly threshold: string
}

export const LowStockV1 = defineEvent<LowStockV1Payload>('stock.low-stock.v1')

export function parseLowStockV1(payload: unknown): LowStockV1Payload {
  const v = obj(payload)
  return {
    variantId: text(v, 'variantId'),
    warehouseId: text(v, 'warehouseId'),
    onHand: decimal(v, 'onHand'),
    available: decimal(v, 'available'),
    threshold: decimal(v, 'threshold'),
  }
}
