/**
 * Integration event sözleşmesi: assets.asset-in-service.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface AssetInServiceV1Payload {
  readonly assetId: string
  readonly classId: string
  readonly inServiceDate?: string
  readonly acquisitionCost: string
}

export const AssetInServiceV1 = defineEvent<AssetInServiceV1Payload>('assets.asset-in-service.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseAssetInServiceV1(payload: unknown): AssetInServiceV1Payload {
  const v = (payload ?? {}) as Partial<AssetInServiceV1Payload>
  if (typeof v.assetId !== 'string' || v.assetId.length === 0) throw new Error('assetId boş olmayan metin olmalı')
  if (typeof v.classId !== 'string' || v.classId.length === 0) throw new Error('classId boş olmayan metin olmalı')
  if (v.inServiceDate !== undefined && typeof v.inServiceDate !== 'string') throw new Error('inServiceDate metin olmalı')
  if (typeof v.acquisitionCost !== 'string') throw new Error('acquisitionCost metin olmalı')
  return {
    assetId: v.assetId!,
    classId: v.classId!,
    ...(v.inServiceDate !== undefined ? { inServiceDate: v.inServiceDate } : {}),
    acquisitionCost: v.acquisitionCost!,
  }
}
