/** DÖF kayıtları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readCapaInput } from '../../application/capa.ts'
import { CapaMachine } from '../../contracts/index.ts'

const VALID = { subject: 'Örnek konu', type: 'corrective', ownerId: 'kayit-1', dueOn: '2026-01-31', problem: 'Örnek problem', analysisMethod: 'five_why', why1: 'Örnek 1. neden', why2: 'Örnek 2. neden', why3: 'Örnek 3. neden', why4: 'Örnek 4. neden', why5: 'Örnek 5. neden', causePeople: 'Örnek insan', causeMethod: 'Örnek yöntem', causeMachine: 'Örnek makine', causeMaterial: 'Örnek malzeme', causeMeasurement: 'Örnek ölçüm', causeEnvironment: 'Örnek ortam', rootCause: 'Örnek kök neden' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readCapaInput(r)
  return { value, issues: r.issues }
}

describe('quality · DÖF girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['subject', 'type', 'ownerId', 'problem', 'analysisMethod']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, type: 'listede-yok!' }).issues.map((i) => i.path)).toContain('type')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = CapaMachine.states.map((s) => s.id) as string[]
    expect(CapaMachine.initial).toBe(ids[0])
    for (const t of CapaMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
