/** Ekip ve ücretler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readMemberInput } from '../../application/member.ts'

const VALID = { projectId: 'kayit-1', userId: 'kayit-1', role: 'Örnek projedeki görevi', billRate: '12,5', costRate: '12,5' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readMemberInput(r)
  return { value, issues: r.issues }
}

describe('project · Ekip üyesi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['projectId', 'userId']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, billRate: '12,5' }).value.billRate).toBe('12.5')
    expect(read({ ...VALID, billRate: 'abc' }).issues.map((i) => i.path)).toContain('billRate')
  })
})
