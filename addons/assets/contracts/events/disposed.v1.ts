/**
 * Integration event sözleşmesi: assets.disposed.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface DisposedV1Payload {
  readonly disposalId: string
  readonly number?: string
  readonly assetId: string
  readonly classId: string
  /** `sale`, `scrap` ya da `loss` */
  readonly kind: string
  readonly date: string
  readonly cost: string
  readonly accumulated: string
  /** KDV hariç satış bedeli; satış değilse 0.00 */
  readonly saleAmount: string
  readonly costCenter?: string
  /** Sınıfın muhasebe hesap grubu (`AssetAccountGroup`) */
  readonly accountGroup?: string
  /** Yeniden değerlemelerin net artışı; kıymet değerlenmemişse yoktur */
  readonly revaluationSurplus?: string
}

export const DisposedV1 = defineEvent<DisposedV1Payload>('assets.disposed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseDisposedV1(payload: unknown): DisposedV1Payload {
  const v = (payload ?? {}) as Partial<DisposedV1Payload>
  if (typeof v.disposalId !== 'string' || v.disposalId.length === 0) throw new Error('disposalId boş olmayan metin olmalı')
  if (typeof v.assetId !== 'string' || v.assetId.length === 0) throw new Error('assetId boş olmayan metin olmalı')
  if (typeof v.classId !== 'string' || v.classId.length === 0) throw new Error('classId boş olmayan metin olmalı')
  if (typeof v.kind !== 'string' || v.kind.length === 0) throw new Error('kind boş olmayan metin olmalı')
  if (typeof v.date !== 'string' || v.date.length === 0) throw new Error('date boş olmayan metin olmalı')
  if (typeof v.cost !== 'string' || v.cost.length === 0) throw new Error('cost boş olmayan metin olmalı')
  if (typeof v.accumulated !== 'string' || v.accumulated.length === 0) throw new Error('accumulated boş olmayan metin olmalı')
  if (typeof v.saleAmount !== 'string' || v.saleAmount.length === 0) throw new Error('saleAmount boş olmayan metin olmalı')
  if (v.costCenter !== undefined && typeof v.costCenter !== 'string') throw new Error('costCenter metin olmalı')
  return {
    disposalId: v.disposalId!,
    assetId: v.assetId!,
    classId: v.classId!,
    kind: v.kind!,
    date: v.date!,
    cost: v.cost!,
    accumulated: v.accumulated!,
    saleAmount: v.saleAmount!,
    ...(v.costCenter !== undefined ? { costCenter: v.costCenter } : {}),
    ...(typeof v.number === 'string' ? { number: v.number } : {}),
    ...(typeof v.accountGroup === 'string' ? { accountGroup: v.accountGroup } : {}),
    ...(typeof v.revaluationSurplus === 'string' ? { revaluationSurplus: v.revaluationSurplus } : {}),
  }
}
