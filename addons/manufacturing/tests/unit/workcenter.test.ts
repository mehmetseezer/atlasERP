/** İş merkezleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readWorkcenterInput } from '../../application/workcenter.ts'
import { WorkcenterMachine } from '../../contracts/index.ts'

const VALID = { code: 'A-01', name: 'Örnek ad', capacityHours: '12,5', efficiency: '12,5', costPerHour: '12,5', workWeek: 'five', supplierId: 'kayit-1', leadDays: 3, downReason: 'Örnek arıza nedeni', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readWorkcenterInput(r)
  return { value, issues: r.issues }
}

describe('manufacturing · İş merkezi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['code', 'name', 'capacityHours', 'efficiency', 'costPerHour']))
  })

  it('kodu büyük harfe çevirir ve geçersiz karakteri reddeder', () => {
    expect(read({ ...VALID, code: 'a-01' }).value.code).toBe('A-01')
    expect(read({ ...VALID, code: 'A 01' }).issues.map((i) => i.path)).toContain('code')
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, capacityHours: '12,5' }).value.capacityHours).toBe('12.5')
    expect(read({ ...VALID, capacityHours: 'abc' }).issues.map((i) => i.path)).toContain('capacityHours')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, workWeek: 'listede-yok!' }).issues.map((i) => i.path)).toContain('workWeek')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = WorkcenterMachine.states.map((s) => s.id) as string[]
    expect(WorkcenterMachine.initial).toBe(ids[0])
    for (const t of WorkcenterMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
