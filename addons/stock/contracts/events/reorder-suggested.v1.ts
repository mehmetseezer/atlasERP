/**
 * stock.reorder-suggested.v1: ikmal önerisi (Modül Kitapçığı Bölüm 20). Bugün iş emrinin eksik
 * malzemesinden (ReportShortage) ve ihtiyaç planlamasından (RequestReplenishment) doğar; yeniden sipariş kuralları v1.1'dedir. purchase `buy` rotasını tüketir.
 */
import { defineEvent } from '@atlas/sdk'
import { decimal, obj, text } from './parse.ts'

export interface ReorderSuggestedV1Payload {
  readonly variantId: string
  readonly warehouseId: string
  /** Stok biriminde, ölçek 3 */
  readonly qty: string
  /** buy | manufacture; boşsa buy */
  readonly route?: string
  /** Kaynak referansı (ör. iş emri, kural kodu) */
  readonly originRef?: string
  /** true: miktar açık taslağa eklenir (kabul edilen planlama önerisi); yoksa deponun toplam eksiğidir */
  readonly additional?: boolean
  /** İhtiyaç tarihi */
  readonly neededBy?: string
}

export const ReorderSuggestedV1 = defineEvent<ReorderSuggestedV1Payload>('stock.reorder-suggested.v1')

export function parseReorderSuggestedV1(payload: unknown): ReorderSuggestedV1Payload {
  const v = obj(payload)
  return {
    variantId: text(v, 'variantId'),
    warehouseId: text(v, 'warehouseId'),
    qty: decimal(v, 'qty'),
    ...(v['route'] ? { route: text(v, 'route') } : {}),
    ...(v['originRef'] ? { originRef: text(v, 'originRef') } : {}),
    ...(v['additional'] === true ? { additional: true } : {}),
    ...(v['neededBy'] ? { neededBy: text(v, 'neededBy') } : {}),
  }
}
