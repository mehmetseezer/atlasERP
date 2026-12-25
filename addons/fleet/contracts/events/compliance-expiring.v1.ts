/**
 * Integration event sözleşmesi: fleet.compliance-expiring.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface ComplianceExpiringV1Payload {
  readonly complianceId: string
  readonly vehicleId: string
  readonly type: 'inspection' | 'traffic_insurance' | 'casco' | 'mtv' | 'emission'
  readonly validTo: string
  readonly daysLeft: number
}

export const ComplianceExpiringV1 = defineEvent<ComplianceExpiringV1Payload>('fleet.compliance-expiring.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseComplianceExpiringV1(payload: unknown): ComplianceExpiringV1Payload {
  const v = (payload ?? {}) as Partial<ComplianceExpiringV1Payload>
  if (typeof v.complianceId !== 'string' || v.complianceId.length === 0) throw new Error('complianceId boş olmayan metin olmalı')
  if (typeof v.vehicleId !== 'string' || v.vehicleId.length === 0) throw new Error('vehicleId boş olmayan metin olmalı')
  if (!['inspection', 'traffic_insurance', 'casco', 'mtv', 'emission'].includes(v.type as string)) throw new Error('type listedeki değerlerden biri olmalı')
  if (typeof v.validTo !== 'string') throw new Error('validTo metin olmalı')
  if (typeof v.daysLeft !== 'number') throw new Error('daysLeft sayı olmalı')
  return {
    complianceId: v.complianceId!,
    vehicleId: v.vehicleId!,
    type: v.type!,
    validTo: v.validTo!,
    daysLeft: v.daysLeft!,
  }
}
