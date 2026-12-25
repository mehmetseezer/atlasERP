/**
 * Integration event sözleşmesi: maintenance.workorder-done.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface WorkorderDoneV1Payload {
  readonly workOrderId: string
  readonly number: string
  readonly equipmentId: string
  readonly type: 'preventive' | 'corrective' | 'predictive'
  readonly downtimeMinutes?: number
  readonly laborCost?: string
  readonly partsCost?: string
}

export const WorkorderDoneV1 = defineEvent<WorkorderDoneV1Payload>('maintenance.workorder-done.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseWorkorderDoneV1(payload: unknown): WorkorderDoneV1Payload {
  const v = (payload ?? {}) as Partial<WorkorderDoneV1Payload>
  if (typeof v.workOrderId !== 'string' || v.workOrderId.length === 0) throw new Error('workOrderId boş olmayan metin olmalı')
  if (typeof v.number !== 'string') throw new Error('number metin olmalı')
  if (typeof v.equipmentId !== 'string' || v.equipmentId.length === 0) throw new Error('equipmentId boş olmayan metin olmalı')
  if (!['preventive', 'corrective', 'predictive'].includes(v.type as string)) throw new Error('type listedeki değerlerden biri olmalı')
  if (v.downtimeMinutes !== undefined && typeof v.downtimeMinutes !== 'number') throw new Error('downtimeMinutes sayı olmalı')
  if (v.laborCost !== undefined && typeof v.laborCost !== 'string') throw new Error('laborCost metin olmalı')
  if (v.partsCost !== undefined && typeof v.partsCost !== 'string') throw new Error('partsCost metin olmalı')
  return {
    workOrderId: v.workOrderId!,
    number: v.number!,
    equipmentId: v.equipmentId!,
    type: v.type!,
    ...(v.downtimeMinutes !== undefined ? { downtimeMinutes: v.downtimeMinutes } : {}),
    ...(v.laborCost !== undefined ? { laborCost: v.laborCost } : {}),
    ...(v.partsCost !== undefined ? { partsCost: v.partsCost } : {}),
  }
}
