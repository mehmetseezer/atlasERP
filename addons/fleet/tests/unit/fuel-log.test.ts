/** Yakıt kayıtları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readFuelLogInput } from '../../application/fuel-log.ts'

const VALID = { vehicleId: 'kayit-1', fueledOn: '2026-01-31', liters: '12,5', amount: '12,5', odometer: 3, fullTank: true, station: 'Örnek istasyon', vendorId: 'Örnek tedarikçi', cardNo: 'Örnek yakıt kartı no', receiptNo: 'Örnek fiş no', note: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readFuelLogInput(r)
  return { value, issues: r.issues }
}

describe('fleet · Yakıt kaydı girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['vehicleId', 'fueledOn', 'liters', 'amount']))
  })

  it('ondalık ayırıcıyı noktaya çevirir', () => {
    expect(read({ ...VALID, liters: '12,5' }).value.liters).toBe('12.5')
    expect(read({ ...VALID, liters: 'abc' }).issues.map((i) => i.path)).toContain('liters')
  })
})
