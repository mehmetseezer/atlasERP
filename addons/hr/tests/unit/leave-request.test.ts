/** İzin talepleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readLeaveRequestInput } from '../../application/leave-request.ts'
import { LeaveRequestMachine } from '../../contracts/index.ts'

const VALID = { employeeId: 'kayit-1', typeId: 'kayit-1', startDate: '2026-01-31', endDate: '2026-01-31', halfDay: true, documentNo: 'Örnek rapor ya da belge no', reason: 'Örnek açıklama' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readLeaveRequestInput(r)
  return { value, issues: r.issues }
}

describe('hr · İzin talebi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['employeeId', 'typeId', 'startDate', 'endDate']))
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = LeaveRequestMachine.states.map((s) => s.id) as string[]
    expect(LeaveRequestMachine.initial).toBe(ids[0])
    for (const t of LeaveRequestMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
