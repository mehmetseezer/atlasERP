/** Ekipmanlar girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readEquipmentInput } from '../../application/equipment.ts'
import { EquipmentMachine } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', typeId: 'kayit-1', parentId: 'kayit-1', location: 'Örnek yer', criticality: 'A', teamId: 'kayit-1', workcenterId: 'Örnek iş merkezi', assetId: 'Örnek sabit kıymet', manufacturer: 'Örnek üretici', model: 'Örnek model', serialNo: 'Örnek seri no', commissionedOn: '2026-01-31', warrantyUntil: '2026-01-31', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readEquipmentInput(r)
  return { value, issues: r.issues }
}

describe('maintenance · Ekipman girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'criticality']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, criticality: 'listede-yok!' }).issues.map((i) => i.path)).toContain('criticality')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = EquipmentMachine.states.map((s) => s.id) as string[]
    expect(EquipmentMachine.initial).toBe(ids[0])
    for (const t of EquipmentMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
