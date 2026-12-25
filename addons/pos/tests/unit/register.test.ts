/** Kasalar ve ÖKC girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readRegisterInput } from '../../application/register.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', storeId: 'kayit-1', cashboxId: 'Örnek nakit kasası', cardAccountId: 'Örnek pOS banka hesabı', ecrProvider: 'Örnek yazar kasa bağlantısı', ecrDeviceId: 'Örnek öKC sicil no', ecrModel: 'Örnek öKC modeli', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readRegisterInput(r)
  return { value, issues: r.issues }
}

describe('pos · Kasa girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'storeId', 'cashboxId']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
