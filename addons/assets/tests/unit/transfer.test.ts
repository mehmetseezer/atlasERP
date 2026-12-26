/** Kıymet transferleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTransferInput } from '../../application/transfer.ts'
import { TransferMachine } from '../../contracts/index.ts'

const VALID = { happenedOn: '2026-01-31', locationId: 'kayit-1', custodianUserId: 'kayit-1', costCenter: 'Örnek yeni masraf merkezi kodu', notes: 'Örnek gerekçe' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTransferInput(r)
  return { value, issues: r.issues }
}

describe('assets · Kıymet transferi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['happenedOn']))
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = TransferMachine.states.map((s) => s.id) as string[]
    expect(TransferMachine.initial).toBe(ids[0])
    for (const t of TransferMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
