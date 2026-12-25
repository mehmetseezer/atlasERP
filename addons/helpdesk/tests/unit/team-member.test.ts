/** Ekip üyeleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTeamMemberInput } from '../../application/team-member.ts'

const VALID = { teamId: 'kayit-1', userId: 'kayit-1', takesTickets: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTeamMemberInput(r)
  return { value, issues: r.issues }
}

describe('helpdesk · Ekip üyesi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['teamId', 'userId']))
  })
})
