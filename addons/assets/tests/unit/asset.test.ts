/** Sabit kıymetler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readAssetInput } from '../../application/asset.ts'
import { AssetMachine } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', classId: 'kayit-1', acquisitionDate: '2026-01-31', inServiceDate: '2026-01-31', acquisitionCost: '12,5', salvageValue: '12,5', usefulLifeMonths: 3, method: 'straight', isPassengerCar: true, prorata: true, locationId: 'kayit-1', custodianUserId: 'kayit-1', costCenter: 'Örnek masraf merkezi kodu', serialNo: 'Örnek seri no', barcode: 'Örnek etiket (barkod)', vendorBillId: 'kayit-1', warrantyUntil: '2026-01-31', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readAssetInput(r)
  return { value, issues: r.issues }
}

describe('assets · Sabit kıymet girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'classId', 'acquisitionDate', 'acquisitionCost']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, acquisitionCost: '12,5' }).value.acquisitionCost).toBe('12.5')
    expect(read({ ...VALID, acquisitionCost: 'abc' }).issues.map((i) => i.path)).toContain('acquisitionCost')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, method: 'listede-yok!' }).issues.map((i) => i.path)).toContain('method')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = AssetMachine.states.map((s) => s.id) as string[]
    expect(AssetMachine.initial).toBe(ids[0])
    for (const t of AssetMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
