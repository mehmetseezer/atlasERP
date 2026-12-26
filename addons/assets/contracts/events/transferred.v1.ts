/** Integration event sözleşmesi: assets.transferred.v1. Kıymetlerin yeri, sorumlusu ya da masraf merkezi değişti. */
import { defineEvent } from '@atlas/sdk'

export interface TransferredLine {
  readonly assetId: string
  readonly fromLocationId?: string
  readonly toLocationId?: string
  readonly fromCustodianUserId?: string
  readonly toCustodianUserId?: string
  readonly fromCostCenter?: string
  readonly toCostCenter?: string
}
export interface TransferredV1Payload {
  readonly transferId: string
  readonly number: string
  readonly date: string
  readonly lines: readonly TransferredLine[]
}

export const TransferredV1 = defineEvent<TransferredV1Payload>('assets.transferred.v1')

const OPTIONAL = ['fromLocationId', 'toLocationId', 'fromCustodianUserId', 'toCustodianUserId', 'fromCostCenter', 'toCostCenter'] as const
export function parseTransferredV1(payload: unknown): TransferredV1Payload {
  const v = (payload ?? {}) as Partial<TransferredV1Payload>
  for (const name of ['transferId', 'number', 'date'] as const)
    if (typeof v[name] !== 'string' || !v[name]) throw new Error(`${name} boş olmayan metin olmalı`)
  if (!Array.isArray(v.lines)) throw new Error('lines liste olmalı')
  return {
    transferId: v.transferId!,
    number: v.number!,
    date: v.date!,
    lines: (v.lines as readonly TransferredLine[]).map((l) => {
      if (typeof l.assetId !== 'string' || !l.assetId) throw new Error('assetId boş olmayan metin olmalı')
      return { assetId: l.assetId, ...Object.fromEntries(OPTIONAL.flatMap((k) => (typeof l[k] === 'string' ? [[k, l[k]]] : []))) }
    }),
  }
}
