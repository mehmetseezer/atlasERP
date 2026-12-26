/** Değer artışları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readImprovementInput } from '../../application/improvement.ts'
import { ImprovementMachine } from '../../contracts/index.ts'

const VALID = { assetId: 'kayit-1', happenedOn: '2026-01-31', amount: '12,5', extraLifeMonths: 3, description: 'Örnek açıklama', vendorBillId: 'kayit-1', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readImprovementInput(r)
  return { value, issues: r.issues }
}

describe('assets · Değer artışı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['assetId', 'happenedOn', 'amount', 'description']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, amount: '12,5' }).value.amount).toBe('12.5')
    expect(read({ ...VALID, amount: 'abc' }).issues.map((i) => i.path)).toContain('amount')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = ImprovementMachine.states.map((s) => s.id) as string[]
    expect(ImprovementMachine.initial).toBe(ids[0])
    for (const t of ImprovementMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
