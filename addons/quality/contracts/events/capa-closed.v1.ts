/**
 * Integration event sözleşmesi: quality.capa-closed.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface CapaClosedV1Payload {
  readonly capaId: string
  readonly number: string
  readonly type: 'corrective' | 'preventive'
  readonly rootCause?: string
}

export const CapaClosedV1 = defineEvent<CapaClosedV1Payload>('quality.capa-closed.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseCapaClosedV1(payload: unknown): CapaClosedV1Payload {
  const v = (payload ?? {}) as Partial<CapaClosedV1Payload>
  if (typeof v.capaId !== 'string' || v.capaId.length === 0) throw new Error('capaId boş olmayan metin olmalı')
  if (typeof v.number !== 'string') throw new Error('number metin olmalı')
  if (!['corrective', 'preventive'].includes(v.type as string)) throw new Error('type listedeki değerlerden biri olmalı')
  if (v.rootCause !== undefined && typeof v.rootCause !== 'string') throw new Error('rootCause metin olmalı')
  return {
    capaId: v.capaId!,
    number: v.number!,
    type: v.type!,
    ...(v.rootCause !== undefined ? { rootCause: v.rootCause } : {}),
  }
}
