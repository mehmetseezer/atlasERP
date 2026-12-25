/** Bakım ekipleri: satır doğrulaması, tutar ve toplamlar (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTeamLines } from '../../application/team-line.ts'
import { teamProblems } from '../../domain/team.ts'

const LINE = { userId: 'kayit-1' } as const

const read = (lines: unknown) => {
  const r = new InputReader({})
  const value = readTeamLines({ lines }, r)
  return { value, paths: r.issues.map((i) => i.path) }
}

describe('maintenance · Bakım ekibi satırları', () => {
  it('geçerli satırı kabul eder, liste olmayanı reddeder', () => {
    expect(read([LINE])).toMatchObject({ value: [{}], paths: [] })
    expect(read(undefined).paths).toEqual(['lines'])
  })

  it('eksik alanın hatası satır sırasını taşır', () => {
    expect(read([LINE, {}]).paths).toEqual(expect.arrayContaining(['lines.1.userId']))
  })

  it('satırsız belge tam değildir', () => {
    expect(teamProblems([])).toHaveLength(1)
    expect(teamProblems([LINE])).toEqual([])
  })
})
