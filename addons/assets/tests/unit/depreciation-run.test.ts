/** Amortisman çalıştırmaları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readDepreciationRunInput } from '../../application/depreciation-run.ts'
import { DepreciationRunMachine } from '../../contracts/index.ts'

const VALID = { period: '2026-01', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readDepreciationRunInput(r)
  return { value, issues: r.issues }
}

describe('assets · Amortisman çalıştırması girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['period']))
  })

  it('dönem YYYY-AA biçiminde olmalı', () => {
    expect(read({ period: '2026-13' }).issues.map((i) => i.path)).toContain('period')
    expect(read({ period: '01.2026' }).issues.map((i) => i.path)).toContain('period')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = DepreciationRunMachine.states.map((s) => s.id) as string[]
    expect(DepreciationRunMachine.initial).toBe(ids[0])
    for (const t of DepreciationRunMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
