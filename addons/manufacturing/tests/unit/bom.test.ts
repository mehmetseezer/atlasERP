/** Ürün reçeteleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readBomInput } from '../../application/bom.ts'
import { BomMachine } from '../../contracts/index.ts'

const VALID = { code: 'A-01', variantId: 'kayit-1', revision: 'Örnek sürüm', kind: 'normal', qty: '12,5', routingId: 'kayit-1', validFrom: '2026-01-31', validTo: '2026-01-31', isDefault: true, notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readBomInput(r)
  return { value, issues: r.issues }
}

describe('manufacturing · Ürün reçetesi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'variantId', 'revision', 'kind', 'qty']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, qty: '12,5' }).value.qty).toBe('12.5')
    expect(read({ ...VALID, qty: 'abc' }).issues.map((i) => i.path)).toContain('qty')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, kind: 'listede-yok!' }).issues.map((i) => i.path)).toContain('kind')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = BomMachine.states.map((s) => s.id) as string[]
    expect(BomMachine.initial).toBe(ids[0])
    for (const t of BomMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
