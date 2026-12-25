/** manufacturing.workcenter-up.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseWorkcenterUpV1 } from '../../contracts/events/workcenter-up.v1.ts'

describe('manufacturing.workcenter-up.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseWorkcenterUpV1({ workcenterId: 'Örnek Kayıt', code: 'A-01' })).toEqual({ workcenterId: 'Örnek Kayıt', code: 'A-01' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseWorkcenterUpV1({ ...{ workcenterId: 'Örnek Kayıt', code: 'A-01' }, workcenterId: undefined })).toThrow()
  })
})
