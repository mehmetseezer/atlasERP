/** Elden çıkarmalar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readDisposalInput } from '../../application/disposal.ts'
import { DisposalMachine } from '../../contracts/index.ts'

const VALID = { assetId: 'kayit-1', kind: 'sale', disposedOn: '2026-01-31', saleAmount: '12,5', buyerId: 'kayit-1', saleTaxId: 'kayit-1', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readDisposalInput(r)
  return { value, issues: r.issues }
}

describe('assets · Elden çıkarma girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['assetId', 'kind', 'disposedOn']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, saleAmount: '12,5' }).value.saleAmount).toBe('12.5')
    expect(read({ ...VALID, saleAmount: 'abc' }).issues.map((i) => i.path)).toContain('saleAmount')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, kind: 'listede-yok!' }).issues.map((i) => i.path)).toContain('kind')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = DisposalMachine.states.map((s) => s.id) as string[]
    expect(DisposalMachine.initial).toBe(ids[0])
    for (const t of DisposalMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
