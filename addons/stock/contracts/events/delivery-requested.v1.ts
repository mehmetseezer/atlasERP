/** stock.delivery-requested.v1: sevk emri oluştu (quality çıkış kontrolü, Modül Kitapçığı stock "Sözleşmeler"). */
import { defineEvent } from '@atlas/sdk'
import { arr, decimal, nullable, obj, optText, text } from './parse.ts'

export interface DeliveryRequestedV1Payload {
  readonly transferId: string
  readonly transferNo: string
  readonly warehouseId: string
  readonly sourceType: string
  readonly sourceId: string
  readonly sourceNo: string
  readonly partnerId: string | null
  /** Mal şirketin değilse sahibi cari (stock 0.10.0) */
  readonly ownerId?: string
  readonly scheduledDate: string
  readonly lines: ReadonlyArray<{
    readonly lineId: string
    readonly variantId: string
    readonly qty: string
    readonly uomCode: string
    /** Aynı miktar stok biriminde (stock 0.7.0) */
    readonly stockQty?: string
  }>
}

export const DeliveryRequestedV1 = defineEvent<DeliveryRequestedV1Payload>('stock.delivery-requested.v1')

export function parseDeliveryRequestedV1(payload: unknown): DeliveryRequestedV1Payload {
  const v = obj(payload)
  return {
    transferId: text(v, 'transferId'),
    transferNo: text(v, 'transferNo'),
    warehouseId: text(v, 'warehouseId'),
    sourceType: optText(v, 'sourceType'),
    sourceId: optText(v, 'sourceId'),
    sourceNo: optText(v, 'sourceNo'),
    partnerId: nullable(v, 'partnerId'),
    ...(optText(v, 'ownerId') ? { ownerId: optText(v, 'ownerId') } : {}),
    scheduledDate: text(v, 'scheduledDate'),
    lines: arr(v, 'lines').map((l) => ({
      lineId: text(l, 'lineId'),
      variantId: text(l, 'variantId'),
      qty: decimal(l, 'qty'),
      uomCode: text(l, 'uomCode'),
      ...(l['stockQty'] === undefined ? {} : { stockQty: decimal(l, 'stockQty') }),
    })),
  }
}
