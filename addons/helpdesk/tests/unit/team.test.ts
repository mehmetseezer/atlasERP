/** Ekipler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTeamInput } from '../../application/team.ts'

const VALID = { name: 'Örnek ekip adı', leadUserId: 'kayit-1', assignment: 'manual', workStart: '09:00', workEnd: '18:00', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTeamInput(r)
  return { value, issues: r.issues }
}

describe('helpdesk · Ekip girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'assignment', 'workStart', 'workEnd']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, assignment: 'listede-yok!' }).issues.map((i) => i.path)).toContain('assignment')
  })

  it('mesai saati SS:DD biçimindedir ve bitiş başlangıçtan sonradır', () => {
    expect(read({ ...VALID, workStart: '9' }).issues.map((i) => i.path)).toContain('workStart')
    expect(read({ ...VALID, workStart: '18:00', workEnd: '09:00' }).issues.map((i) => i.path)).toContain('workEnd')
  })
})
