/**
 * Hasar ve cezalar: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import type { HandlerContext } from '@atlas/sdk'
import { IncidentRecordedV1, type IncidentDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type IncidentSignal = 'create' | 'update'

export async function signalIncident(ctx: HandlerContext, on: IncidentSignal, after: IncidentDto, _before?: IncidentDto): Promise<void> {
  if (on === 'create')
    ctx.publish(IncidentRecordedV1, { incidentId: after.id, vehicleId: after.vehicleId, type: after.type, occurredOn: after.occurredOn, ...(after.driverId !== null ? { driverId: after.driverId } : {}), ...(after.amount !== null ? { amount: after.amount } : {}), chargedToDriver: after.chargedToDriver }, { aggregateId: after.id })
}
