/** maintenance.equipment-down.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseEquipmentDownV1 } from '../../contracts/events/equipment-down.v1.ts'

describe('maintenance.equipment-down.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseEquipmentDownV1({ equipmentId: 'Örnek Kayıt', code: 'A-01', criticality: 'A', downReason: 'Örnek Duruş nedeni' })).toEqual({ equipmentId: 'Örnek Kayıt', code: 'A-01', criticality: 'A', downReason: 'Örnek Duruş nedeni' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseEquipmentDownV1({ ...{ equipmentId: 'Örnek Kayıt', code: 'A-01', criticality: 'A', downReason: 'Örnek Duruş nedeni' }, equipmentId: undefined })).toThrow()
  })
})
