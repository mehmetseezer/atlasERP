/** manufacturing.workcenter-down.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseWorkcenterDownV1 } from '../../contracts/events/workcenter-down.v1.ts'

describe('manufacturing.workcenter-down.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseWorkcenterDownV1({ workcenterId: 'Örnek Kayıt', code: 'A-01', downReason: 'Örnek Arıza nedeni' })).toEqual({ workcenterId: 'Örnek Kayıt', code: 'A-01', downReason: 'Örnek Arıza nedeni' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseWorkcenterDownV1({ ...{ workcenterId: 'Örnek Kayıt', code: 'A-01', downReason: 'Örnek Arıza nedeni' }, workcenterId: undefined })).toThrow()
  })
})
