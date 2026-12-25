/**
 * Integration event sözleşmesi: maintenance.equipment-down.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface EquipmentDownV1Payload {
  readonly equipmentId: string
  readonly code: string
  readonly criticality: 'A' | 'B' | 'C'
  readonly downReason?: string
  /** Arıza değil, planlı bakım */
  readonly planned?: boolean
}

export const EquipmentDownV1 = defineEvent<EquipmentDownV1Payload>('maintenance.equipment-down.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseEquipmentDownV1(payload: unknown): EquipmentDownV1Payload {
  const v = (payload ?? {}) as Partial<EquipmentDownV1Payload>
  if (typeof v.equipmentId !== 'string' || v.equipmentId.length === 0) throw new Error('equipmentId boş olmayan metin olmalı')
  if (typeof v.code !== 'string' || v.code.length === 0) throw new Error('code boş olmayan metin olmalı')
  if (!['A', 'B', 'C'].includes(v.criticality as string)) throw new Error('criticality listedeki değerlerden biri olmalı')
  if (v.downReason !== undefined && typeof v.downReason !== 'string') throw new Error('downReason metin olmalı')
  if (v.planned !== undefined && typeof v.planned !== 'boolean') throw new Error('planned evet/hayır olmalı')
  return {
    equipmentId: v.equipmentId!,
    code: v.code!,
    criticality: v.criticality!,
    ...(v.downReason !== undefined ? { downReason: v.downReason } : {}),
    ...(v.planned !== undefined ? { planned: v.planned } : {}),
  }
}
