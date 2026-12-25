/**
 * Integration event sözleşmesi: manufacturing.workcenter-up.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface WorkcenterUpV1Payload {
  readonly workcenterId: string
  readonly code: string
}

export const WorkcenterUpV1 = defineEvent<WorkcenterUpV1Payload>('manufacturing.workcenter-up.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseWorkcenterUpV1(payload: unknown): WorkcenterUpV1Payload {
  const v = (payload ?? {}) as Partial<WorkcenterUpV1Payload>
  if (typeof v.workcenterId !== 'string' || v.workcenterId.length === 0) throw new Error('workcenterId boş olmayan metin olmalı')
  if (typeof v.code !== 'string' || v.code.length === 0) throw new Error('code boş olmayan metin olmalı')
  return {
    workcenterId: v.workcenterId!,
    code: v.code!,
  }
}
