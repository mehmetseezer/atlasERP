/** Arıza bildirimleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readRequestInput } from '../../application/request.ts'
import { RequestMachine } from '../../contracts/index.ts'

const VALID = { equipmentId: 'kayit-1', description: 'Örnek sorun', equipmentStopped: true, priority: 'low', failureCodeId: 'kayit-1', reportedById: 'kayit-1' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readRequestInput(r)
  return { value, issues: r.issues }
}

describe('maintenance · Arıza bildirimi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['equipmentId', 'description', 'priority', 'reportedById']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, priority: 'listede-yok!' }).issues.map((i) => i.path)).toContain('priority')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = RequestMachine.states.map((s) => s.id) as string[]
    expect(RequestMachine.initial).toBe(ids[0])
    for (const t of RequestMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
