/** Projeler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readProjectInput } from '../../application/project.ts'
import { ProjectMachine } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek proje adı', partnerId: 'kayit-1', billingType: 'time_material', managerUserId: 'kayit-1', privacy: 'team', startDate: '2026-01-31', endDate: '2026-01-31', budgetHours: '12,5', budgetAmount: '12,5', contractAmount: '12,5', currencyCode: 'TRY', hourlyRate: '12,5', taxId: 'kayit-1', description: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readProjectInput(r)
  return { value, issues: r.issues }
}

describe('project · Proje girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'billingType', 'managerUserId', 'privacy', 'currencyCode']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, budgetHours: '12,5' }).value.budgetHours).toBe('12.5')
    expect(read({ ...VALID, budgetHours: 'abc' }).issues.map((i) => i.path)).toContain('budgetHours')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, billingType: 'listede-yok!' }).issues.map((i) => i.path)).toContain('billingType')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = ProjectMachine.states.map((s) => s.id) as string[]
    expect(ProjectMachine.initial).toBe(ids[0])
    for (const t of ProjectMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
