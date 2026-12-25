/** Uygunsuzluklar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readNcrInput } from '../../application/ncr.ts'
import { NcrMachine } from '../../contracts/index.ts'

const VALID = { subject: 'Örnek konu', sourceType: 'supplier', sourceRef: 'Örnek kaynak belge', typeId: 'kayit-1', severity: 'minor', variantId: 'kayit-1', lotNo: 'Örnek lot no', qty: '12,5', supplierId: 'kayit-1', customerId: 'kayit-1', responsibleId: 'kayit-1', capaId: 'kayit-1', description: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readNcrInput(r)
  return { value, issues: r.issues }
}

describe('quality · Uygunsuzluk girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['subject', 'sourceType', 'severity']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, qty: '12,5' }).value.qty).toBe('12.5')
    expect(read({ ...VALID, qty: 'abc' }).issues.map((i) => i.path)).toContain('qty')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, sourceType: 'listede-yok!' }).issues.map((i) => i.path)).toContain('sourceType')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = NcrMachine.states.map((s) => s.id) as string[]
    expect(NcrMachine.initial).toBe(ids[0])
    for (const t of NcrMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
