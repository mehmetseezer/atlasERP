/** project.project-closed.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseProjectClosedV1 } from '../../contracts/events/project-closed.v1.ts'

describe('project.project-closed.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseProjectClosedV1({ projectId: 'Örnek Kayıt', code: 'A-01', partnerId: 'kayit-1' })).toEqual({ projectId: 'Örnek Kayıt', code: 'A-01', partnerId: 'kayit-1' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseProjectClosedV1({ ...{ projectId: 'Örnek Kayıt', code: 'A-01', partnerId: 'kayit-1' }, projectId: undefined })).toThrow()
  })
})
