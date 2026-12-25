/** maintenance.equipment-up.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseEquipmentUpV1 } from '../../contracts/events/equipment-up.v1.ts'

describe('maintenance.equipment-up.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseEquipmentUpV1({ equipmentId: 'Örnek Kayıt', code: 'A-01' })).toEqual({ equipmentId: 'Örnek Kayıt', code: 'A-01' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseEquipmentUpV1({ ...{ equipmentId: 'Örnek Kayıt', code: 'A-01' }, equipmentId: undefined })).toThrow()
  })
})
