/** Bekleyen edinimler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readPendingAcquisitionInput } from '../../application/pending-acquisition.ts'
import { PendingAcquisitionMachine } from '../../contracts/index.ts'

const VALID = { invoiceNo: 'Örnek fatura no', invoiceDate: '2026-01-31', vendorBillId: 'kayit-1', invoiceLineId: 'Örnek fatura satırı', description: 'Örnek açıklama', qty: '12,5', amount: '12,5' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readPendingAcquisitionInput(r)
  return { value, issues: r.issues }
}

describe('assets · Bekleyen edinim girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['invoiceNo', 'invoiceDate', 'vendorBillId', 'invoiceLineId', 'description', 'qty', 'amount']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, qty: '12,5' }).value.qty).toBe('12.5')
    expect(read({ ...VALID, qty: 'abc' }).issues.map((i) => i.path)).toContain('qty')
  })

  it('durum makinesi: başlangıç ilk durum, geçişler bilinen durumlara gider', () => {
    const ids = PendingAcquisitionMachine.states.map((s) => s.id) as string[]
    expect(PendingAcquisitionMachine.initial).toBe(ids[0])
    for (const t of PendingAcquisitionMachine.transitions) {
      expect(ids).toContain(t.to)
      for (const f of t.from) expect(ids).toContain(f)
    }
  })
})
