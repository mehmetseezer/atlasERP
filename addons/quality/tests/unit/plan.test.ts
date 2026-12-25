/** Kontrol planları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readPlanInput } from '../../application/plan.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', trigger: 'receipt', productId: 'kayit-1', supplierId: 'kayit-1', workcenterId: 'Örnek iş merkezi', sampling: 'all', sampleValue: '12,5', aqlTableId: 'kayit-1', blocksShipment: true, inspectorId: 'kayit-1', rejectNotifyId: 'kayit-1', certificateNo: 'Örnek tSE belge no', notes: 'Örnek talimat', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readPlanInput(r)
  return { value, issues: r.issues }
}

describe('quality · Kontrol planı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'trigger', 'sampling']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('ürün ve kategori birlikte ya da ikisi de boş olamaz; elle açılan planda kapsam isteğe bağlıdır', () => {
    const { productId: _p, ...open } = VALID
    expect(read({ ...VALID, categoryId: 'kayit-2' }).issues.map((i) => i.path)).toEqual(['categoryId'])
    expect(read(open).issues.map((i) => i.path)).toEqual(['productId'])
    expect(read({ ...open, trigger: 'manual' }).issues).toEqual([])
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, trigger: 'listede-yok!' }).issues.map((i) => i.path)).toContain('trigger')
  })
})
