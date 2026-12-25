/** fleet.compliance-expiring.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseComplianceExpiringV1 } from '../../contracts/events/compliance-expiring.v1.ts'

describe('fleet.compliance-expiring.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseComplianceExpiringV1({ complianceId: 'Örnek Compliance id', vehicleId: 'Örnek Vehicle id', type: 'inspection', validTo: '2026-01-31', daysLeft: 3 })).toEqual({ complianceId: 'Örnek Compliance id', vehicleId: 'Örnek Vehicle id', type: 'inspection', validTo: '2026-01-31', daysLeft: 3 })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseComplianceExpiringV1({ ...{ complianceId: 'Örnek Compliance id', vehicleId: 'Örnek Vehicle id', type: 'inspection', validTo: '2026-01-31', daysLeft: 3 }, complianceId: undefined })).toThrow()
  })
})
