/** fleet.incident-recorded.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseIncidentRecordedV1 } from '../../contracts/events/incident-recorded.v1.ts'

describe('fleet.incident-recorded.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseIncidentRecordedV1({ incidentId: 'Örnek Kayıt', vehicleId: 'kayit-1', type: 'accident', occurredOn: '2026-01-31', driverId: 'kayit-1', amount: '12.5', chargedToDriver: true })).toEqual({ incidentId: 'Örnek Kayıt', vehicleId: 'kayit-1', type: 'accident', occurredOn: '2026-01-31', driverId: 'kayit-1', amount: '12.5', chargedToDriver: true })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseIncidentRecordedV1({ ...{ incidentId: 'Örnek Kayıt', vehicleId: 'kayit-1', type: 'accident', occurredOn: '2026-01-31', driverId: 'kayit-1', amount: '12.5', chargedToDriver: true }, incidentId: undefined })).toThrow()
  })
})
