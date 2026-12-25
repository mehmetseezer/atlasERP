/** project.project-created.v1 sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parseProjectCreatedV1 } from '../../contracts/events/project-created.v1.ts'

describe('project.project-created.v1', () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parseProjectCreatedV1({ projectId: 'Örnek Kayıt', code: 'A-01', name: 'Örnek Proje adı', partnerId: 'kayit-1', managerUserId: 'kayit-1' })).toEqual({ projectId: 'Örnek Kayıt', code: 'A-01', name: 'Örnek Proje adı', partnerId: 'kayit-1', managerUserId: 'kayit-1' })
  })

  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parseProjectCreatedV1({ ...{ projectId: 'Örnek Kayıt', code: 'A-01', name: 'Örnek Proje adı', partnerId: 'kayit-1', managerUserId: 'kayit-1' }, projectId: undefined })).toThrow()
  })
})
