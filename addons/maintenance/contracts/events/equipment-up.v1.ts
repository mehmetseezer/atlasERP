/**
 * Integration event sözleşmesi: maintenance.equipment-up.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface EquipmentUpV1Payload {
  readonly equipmentId: string
  readonly code: string
}

export const EquipmentUpV1 = defineEvent<EquipmentUpV1Payload>('maintenance.equipment-up.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseEquipmentUpV1(payload: unknown): EquipmentUpV1Payload {
  const v = (payload ?? {}) as Partial<EquipmentUpV1Payload>
  if (typeof v.equipmentId !== 'string' || v.equipmentId.length === 0) throw new Error('equipmentId boş olmayan metin olmalı')
  if (typeof v.code !== 'string' || v.code.length === 0) throw new Error('code boş olmayan metin olmalı')
  return {
    equipmentId: v.equipmentId!,
    code: v.code!,
  }
}
