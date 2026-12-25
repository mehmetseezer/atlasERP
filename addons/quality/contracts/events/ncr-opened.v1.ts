/**
 * Integration event sözleşmesi: quality.ncr-opened.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface NcrOpenedV1Payload {
  readonly ncrId: string
  readonly number: string
  readonly sourceType: 'supplier' | 'production' | 'customer' | 'internal'
  readonly sourceRef?: string
  readonly variantId?: string
  readonly qty?: string
  readonly supplierId?: string
  readonly severity: 'minor' | 'major' | 'critical'
}

export const NcrOpenedV1 = defineEvent<NcrOpenedV1Payload>('quality.ncr-opened.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseNcrOpenedV1(payload: unknown): NcrOpenedV1Payload {
  const v = (payload ?? {}) as Partial<NcrOpenedV1Payload>
  if (typeof v.ncrId !== 'string' || v.ncrId.length === 0) throw new Error('ncrId boş olmayan metin olmalı')
  if (typeof v.number !== 'string') throw new Error('number metin olmalı')
  if (!['supplier', 'production', 'customer', 'internal'].includes(v.sourceType as string)) throw new Error('sourceType listedeki değerlerden biri olmalı')
  if (v.sourceRef !== undefined && typeof v.sourceRef !== 'string') throw new Error('sourceRef metin olmalı')
  if (v.variantId !== undefined && typeof v.variantId !== 'string') throw new Error('variantId metin olmalı')
  if (v.qty !== undefined && typeof v.qty !== 'string') throw new Error('qty metin olmalı')
  if (v.supplierId !== undefined && typeof v.supplierId !== 'string') throw new Error('supplierId metin olmalı')
  if (!['minor', 'major', 'critical'].includes(v.severity as string)) throw new Error('severity listedeki değerlerden biri olmalı')
  return {
    ncrId: v.ncrId!,
    number: v.number!,
    sourceType: v.sourceType!,
    ...(v.sourceRef !== undefined ? { sourceRef: v.sourceRef } : {}),
    ...(v.variantId !== undefined ? { variantId: v.variantId } : {}),
    ...(v.qty !== undefined ? { qty: v.qty } : {}),
    ...(v.supplierId !== undefined ? { supplierId: v.supplierId } : {}),
    severity: v.severity!,
  }
}
