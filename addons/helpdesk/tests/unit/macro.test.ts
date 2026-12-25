/** Yanıt şablonları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readMacroInput } from '../../application/macro.ts'

const VALID = { name: 'Örnek şablon adı', body: 'Örnek yanıt metni', nextStatus: 'pending_customer', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readMacroInput(r)
  return { value, issues: r.issues }
}

describe('helpdesk · Yanıt şablonu girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'body']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, nextStatus: 'listede-yok!' }).issues.map((i) => i.path)).toContain('nextStatus')
  })
})
