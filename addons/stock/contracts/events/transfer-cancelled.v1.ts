/** stock.transfer-cancelled.v1: transfer emri iptal edildi (iskelet: atlas make:event). */
import { defineEvent } from '@atlas/sdk'
import { obj, optText, text } from './parse.ts'

export interface TransferCancelledV1Payload {
  readonly transferId: string
  readonly transferNo: string
  readonly type: string
  readonly sourceType: string
  readonly sourceId: string
}

export const TransferCancelledV1 = defineEvent<TransferCancelledV1Payload>('stock.transfer-cancelled.v1')

export function parseTransferCancelledV1(payload: unknown): TransferCancelledV1Payload {
  const v = obj(payload)
  return {
    transferId: text(v, 'transferId'),
    transferNo: text(v, 'transferNo'),
    type: text(v, 'type'),
    sourceType: optText(v, 'sourceType'),
    sourceId: optText(v, 'sourceId'),
  }
}
