/** Operatörler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readOperatorInput } from '../../application/operator.ts'

const VALID = { code: 'A-01', name: 'Örnek ad soyad', badge: 'Örnek kart numarası', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readOperatorInput(r)
  return { value, issues: r.issues }
}

describe('manufacturing · Operatör girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })
})
