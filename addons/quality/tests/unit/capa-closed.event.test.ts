/** quality.capa-closed.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseCapaClosedV1 } from '../../contracts/events/capa-closed.v1.ts'

describe('quality.capa-closed.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseCapaClosedV1({ capaId: 'Örnek Kayıt', number: 'Örnek DÖF no', type: 'corrective', rootCause: 'Örnek Kök neden' })).toEqual({ capaId: 'Örnek Kayıt', number: 'Örnek DÖF no', type: 'corrective', rootCause: 'Örnek Kök neden' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseCapaClosedV1({ ...{ capaId: 'Örnek Kayıt', number: 'Örnek DÖF no', type: 'corrective', rootCause: 'Örnek Kök neden' }, capaId: undefined })).toThrow()
  })
})
