/**
 * Integration event sözleşmesi: assets.depreciation-posted.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface DepreciationPostedLineV1 {
  readonly assetId: string
  readonly classId: string
  /** Masraf merkezi kodu; yoksa boş */
  readonly costCenter: string
  /** Sınıfın muhasebe hesap grubu (`AssetAccountGroup`) */
  readonly accountGroup?: string
  /** Yerel para biriminde */
  readonly amount: string
}
export interface DepreciationPostedV1Payload {
  /** YYYY-AA */
  readonly period: string
  /** Dönem çalıştırması ya da elden çıkarma */
  readonly sourceType: 'run' | 'disposal'
  readonly sourceId: string
  /** Çalıştırmanın ya da elden çıkarmanın numarası */
  readonly sourceNo?: string
  readonly total: string
  readonly lines: readonly DepreciationPostedLineV1[]
}

export const DepreciationPostedV1 = defineEvent<DepreciationPostedV1Payload>('assets.depreciation-posted.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseDepreciationPostedV1(payload: unknown): DepreciationPostedV1Payload {
  const v = (payload ?? {}) as Partial<DepreciationPostedV1Payload>
  if (typeof v.period !== 'string' || v.period.length === 0) throw new Error('period boş olmayan metin olmalı')
  if (typeof v.sourceId !== 'string' || v.sourceId.length === 0) throw new Error('sourceId boş olmayan metin olmalı')
  if (typeof v.total !== 'string' || v.total.length === 0) throw new Error('total boş olmayan metin olmalı')
  if (v.sourceType !== 'run' && v.sourceType !== 'disposal') throw new Error('sourceType run veya disposal olmalı')
  if (!Array.isArray(v.lines)) throw new Error('lines dizi olmalı')
  const lines = v.lines.map((raw, i) => {
    const l = (raw ?? {}) as Partial<DepreciationPostedLineV1>
    for (const key of ['assetId', 'classId', 'amount'] as const)
      if (typeof l[key] !== 'string' || l[key].length === 0) throw new Error(`lines[${i}].${key} boş olmayan metin olmalı`)
    return {
      assetId: l.assetId!,
      classId: l.classId!,
      costCenter: typeof l.costCenter === 'string' ? l.costCenter : '',
      ...(typeof l.accountGroup === 'string' ? { accountGroup: l.accountGroup } : {}),
      amount: l.amount!,
    }
  })
  return {
    period: v.period!,
    sourceType: v.sourceType,
    sourceId: v.sourceId!,
    ...(typeof v.sourceNo === 'string' ? { sourceNo: v.sourceNo } : {}),
    total: v.total!,
    lines,
  }
}
