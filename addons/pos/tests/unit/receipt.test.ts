/** Fişler girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readReceiptInput } from '../../application/receipt.ts'

const VALID = { storeId: 'kayit-1', cashierId: 'kayit-1', notes: 'Örnek not' }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readReceiptInput(r)
  return { value, issues: r.issues }
}

describe('pos · Fiş girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['storeId', 'cashierId']))
  })
})
