/** DÖF aksiyonları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCapaActionInput } from '../../application/capa-action.ts'
import { CapaActionMachine } from '../../contracts/index.ts'

const VALID = { subject: 'Örnek aksiyon', capaId: 'kayit-1', ownerId: 'kayit-1', dueOn: '2026-01-31', notes: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCapaActionInput(r)
  return { value, issues: r.issues }
}

describe('quality · DÖF aksiyonu girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['subject', 'capaId', 'ownerId', 'dueOn']))
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = CapaActionMachine.states.map((s) => s.id) as string[]
    expect(CapaActionMachine.initial).toBe(ids[0])
    for (const t of CapaActionMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
