import { describe, expect, it } from 'vitest'
import { AuthorizationError, ConcurrencyError, NotFoundError, ValidationError } from '@atlas/kernel'
import { BULK_MAX, bulkMessage, bulkPicks, listState, runBulk } from '../src/bulk.ts'

const picks = ['a', 'b', 'c'].map((id) => ({ id, version: 1 }))

describe('toplu işlem', () => {
  it('seçimi formdan okur; boş ve fazla seçimi reddeder', () => {
    expect(bulkPicks({ pick_a: '3', pick_b: 'x', pick_: '1', note: '1' })).toEqual([{ id: 'a', version: 3 }])
    expect(() => bulkPicks({ note: 'x' })).toThrow(/en az bir kayıt/)
    expect(() => bulkPicks(Object.fromEntries(Array.from({ length: BULK_MAX + 1 }, (_x, i) => [`pick_${i}`, '1'])))).toThrow(/en çok/)
  })

  it('yapılamayan kayıt öbürlerini durdurmaz ve nedeni yazılır', async () => {
    const result = await runBulk(
      picks,
      ({ id }) => {
        if (id === 'a') throw new ConcurrencyError('eski')
        if (id === 'b') throw new ValidationError('Geçersiz girdi', [{ path: 'note', message: 'zorunlu' }])
        return Promise.resolve()
      },
      { note: 'Not' }
    )
    expect(result).toEqual({ done: 1, failed: [{ id: 'a', message: expect.stringContaining('değiştirilmiş') as string }, { id: 'b', message: 'Not: zorunlu' }] })
  })

  it('yetki hatası ilk kayıtta fırlatılır; sonraki beklenmeyen hata tamamlananları gizlemez', async () => {
    await expect(runBulk(picks, () => Promise.reject(new AuthorizationError('izin yok')))).rejects.toThrow('izin yok')
    const seen: string[] = []
    const { done, failed } = await runBulk(picks, ({ id }) => {
      seen.push(id)
      return id === 'b' ? Promise.reject(new Error('iç ayrıntı')) : id === 'c' ? Promise.reject(new NotFoundError('Kayıt bulunamadı.')) : Promise.resolve()
    })
    expect([done, seen]).toEqual([1, ['a', 'b', 'c']])
    expect(failed[0]!.message).not.toContain('iç ayrıntı')
  })

  it('listenin süzgecini korur, sonucu yalnızca sayıysa gösterir', () => {
    expect(listState({ q: 'ali', page: '2', evil: 'x' })).toBe('q=ali&page=2')
    expect(bulkMessage({ done: '3' })).toBe('3 kayıtta işlem yapıldı.')
    expect(bulkMessage({ done: '<b>' })).toBe('')
  })
})
