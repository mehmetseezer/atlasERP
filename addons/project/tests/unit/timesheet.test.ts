/** Zaman kayıtları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readTimesheetInput } from '../../application/timesheet.ts'
import { TimesheetMachine } from '../../contracts/index.ts'

const VALID = { projectId: 'kayit-1', taskId: 'kayit-1', userId: 'kayit-1', workDate: '2026-01-31', hours: '12,5', billable: true, description: 'Örnek açıklama', source: 'manual', billRate: '12,5', invoiceId: 'Örnek fatura', rejectReason: 'Örnek ret nedeni' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readTimesheetInput(r)
  return { value, issues: r.issues }
}

describe('project · Zaman kaydı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['projectId', 'userId', 'workDate', 'hours']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, hours: '12,5' }).value.hours).toBe('12.5')
    expect(read({ ...VALID, hours: 'abc' }).issues.map((i) => i.path)).toContain('hours')
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, source: 'listede-yok!' }).issues.map((i) => i.path)).toContain('source')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = TimesheetMachine.states.map((s) => s.id) as string[]
    expect(TimesheetMachine.initial).toBe(ids[0])
    for (const t of TimesheetMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
