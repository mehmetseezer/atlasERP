/**
 * Integration event sözleşmesi: manufacturing.workcenter-down.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface WorkcenterDownV1Payload {
  readonly workcenterId: string
  readonly code: string
  readonly downReason?: string
}

export const WorkcenterDownV1 = defineEvent<WorkcenterDownV1Payload>('manufacturing.workcenter-down.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseWorkcenterDownV1(payload: unknown): WorkcenterDownV1Payload {
  const v = (payload ?? {}) as Partial<WorkcenterDownV1Payload>
  if (typeof v.workcenterId !== 'string' || v.workcenterId.length === 0) throw new Error('workcenterId boş olmayan metin olmalı')
  if (typeof v.code !== 'string' || v.code.length === 0) throw new Error('code boş olmayan metin olmalı')
  if (v.downReason !== undefined && typeof v.downReason !== 'string') throw new Error('downReason metin olmalı')
  return {
    workcenterId: v.workcenterId!,
    code: v.code!,
    ...(v.downReason !== undefined ? { downReason: v.downReason } : {}),
  }
}
