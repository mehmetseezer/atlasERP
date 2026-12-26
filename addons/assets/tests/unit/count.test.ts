/** Kıymet sayımları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCountInput } from '../../application/count.ts'
import { CountMachine } from '../../contracts/index.ts'

const VALID = { countedOn: '2026-01-31', locationId: 'kayit-1', counterUserId: 'kayit-1', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCountInput(r)
  return { value, issues: r.issues }
}

describe('assets · Kıymet sayımı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['countedOn']))
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = CountMachine.states.map((s) => s.id) as string[]
    expect(CountMachine.initial).toBe(ids[0])
    for (const t of CountMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
