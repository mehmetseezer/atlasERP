/** Web formları girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readWebFormInput } from '../../application/web-form.ts'

const VALID = { name: 'Örnek ad', active: true, sourceId: 'kayit-1', campaignId: 'kayit-1', ownerId: 'kayit-1', title: 'Örnek başlık', intro: 'Örnek açıklama', phoneField: 'hidden', askIndustry: true, askCompanySize: true, thanks: 'Örnek teşekkür metni', privacyText: 'Örnek aydınlatma metni', askConsent: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readWebFormInput(r)
  return { value, issues: r.issues }
}

describe('crm · Web formu girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['name', 'title', 'phoneField', 'privacyText']))
  })

  it('seçim listesinde olmayan değeri reddeder', () => {
    expect(read({ ...VALID, phoneField: 'listede-yok!' }).issues.map((i) => i.path)).toContain('phoneField')
  })
})
