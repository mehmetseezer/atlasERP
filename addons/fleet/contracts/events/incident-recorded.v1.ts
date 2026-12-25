/**
 * Integration event sözleşmesi: fleet.incident-recorded.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface IncidentRecordedV1Payload {
  readonly incidentId: string
  readonly vehicleId: string
  readonly type: 'accident' | 'damage' | 'fine'
  readonly occurredOn: string
  readonly driverId?: string
  readonly amount?: string
  readonly chargedToDriver: boolean
}

export const IncidentRecordedV1 = defineEvent<IncidentRecordedV1Payload>('fleet.incident-recorded.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseIncidentRecordedV1(payload: unknown): IncidentRecordedV1Payload {
  const v = (payload ?? {}) as Partial<IncidentRecordedV1Payload>
  if (typeof v.incidentId !== 'string' || v.incidentId.length === 0) throw new Error('incidentId boş olmayan metin olmalı')
  if (typeof v.vehicleId !== 'string' || v.vehicleId.length === 0) throw new Error('vehicleId boş olmayan metin olmalı')
  if (!['accident', 'damage', 'fine'].includes(v.type as string)) throw new Error('type listedeki değerlerden biri olmalı')
  if (typeof v.occurredOn !== 'string') throw new Error('occurredOn metin olmalı')
  if (v.driverId !== undefined && typeof v.driverId !== 'string') throw new Error('driverId metin olmalı')
  if (v.amount !== undefined && typeof v.amount !== 'string') throw new Error('amount metin olmalı')
  if (typeof v.chargedToDriver !== 'boolean') throw new Error('chargedToDriver mantıksal değer olmalı')
  return {
    incidentId: v.incidentId!,
    vehicleId: v.vehicleId!,
    type: v.type!,
    occurredOn: v.occurredOn!,
    ...(v.driverId !== undefined ? { driverId: v.driverId } : {}),
    ...(v.amount !== undefined ? { amount: v.amount } : {}),
    chargedToDriver: v.chargedToDriver!,
  }
}
