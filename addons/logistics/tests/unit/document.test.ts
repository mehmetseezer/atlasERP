/** Belgeler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readDocumentInput } from '../../application/document.ts'
import { DocumentMachine } from '../../contracts/index.ts'

const VALID = { owner: 'company', carrierId: 'kayit-1', carrierVehicleId: 'kayit-1', carrierDriverId: 'kayit-1', vehicleId: 'kayit-1', driverId: 'kayit-1', type: 'licence', title: 'Örnek açıklama', documentNo: 'Örnek belge no', validFrom: '2026-01-31', validTo: '2026-01-31', responsibleId: 'kayit-1', notes: 'Örnek notlar' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readDocumentInput(r)
  return { value, issues: r.issues }
}

describe('logistics · Belge girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['owner', 'type', 'responsibleId']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, owner: 'listede-yok!' }).issues.map((i) => i.path)).toContain('owner')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = DocumentMachine.states.map((s) => s.id) as string[]
    expect(DocumentMachine.initial).toBe(ids[0])
    for (const t of DocumentMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
