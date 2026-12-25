/**
 * Ekipmanlar: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import type { HandlerContext } from '@atlas/sdk'
import { EquipmentDownV1, EquipmentUpV1, type EquipmentDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type EquipmentSignal = 'create' | 'update' | 'down' | 'maintain' | 'up' | 'retire' | 'restore'

export async function signalEquipment(ctx: HandlerContext, on: EquipmentSignal, after: EquipmentDto, _before?: EquipmentDto): Promise<void> {
  if (on === 'down')
    ctx.publish(EquipmentDownV1, { equipmentId: after.id, code: after.code, criticality: after.criticality, ...(after.downReason ? { downReason: after.downReason } : {}) }, { aggregateId: after.id })
  if (on === 'up')
    ctx.publish(EquipmentUpV1, { equipmentId: after.id, code: after.code }, { aggregateId: after.id })
}
