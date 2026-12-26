/** Cari mutabakat mektubu (Modül Kitapçığı finance, "Cari › Mutabakat"). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
interface Letter {
  id: string
  version: number
  status: string
  balance: string
  answerBalance: string
  currentBalance: string
}

describe('Finans · cari mutabakat', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let partner: string
  const cmd = <T = { id: string; version: number }>(name: string, input: unknown) => harness.dispatch<T>(`${name}.v1`, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const invoice = async (net: string, invoiceDate: string) => {
    const d = await cmd('finance.create-invoice', { partnerId: partner, invoiceDate, dueDate: invoiceDate, lines: [{ description: 'Hizmet', qty: '1', unitPrice: net }] })
    await cmd('finance.post-invoice', { id: d.id, version: d.version })
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    partner = await withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner', { kind: 'company', name: 'Nordwind GmbH', countryCode: 'DE', foreignTaxId: 'DE400000001', email: 'muhasebe@nordwind.test', roles: ['customer'] })).id)
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('bakiye mektup gününde dondurulur, yazdırılır; yanıt kaydedilir ve sonradan değişen bakiye uyarılır', async () => {
    await invoice('1000', '2026-10-01')
    await invoice('500', '2026-11-01')
    const page = await web.get('/finance/balance-letters?date=2026-10-31')
    expect(page.text).toContain('1.000,00 TRY borçlu')
    const form = { date: '2026-10-31', [`pick_${partner}`]: '1' }
    expect((await web.post('/finance/balance-letters', form)).status).toBe(303)
    expect(await cmd('finance.create-balance-letters', { date: '2026-10-31', partnerIds: [partner] })).toEqual({ created: 0, skipped: 1 })
    const [letter] = await q<Letter[]>('finance.list-balance-letters')
    expect(letter).toMatchObject({ balance: '1000.00', status: 'open' })
    for (const path of [`${letter!.id}/print`, 'print?date=2026-10-31']) {
      const print = await web.get(`/finance/balance-letters/${path}`)
      expect(print.text).toContain('Sayın Nordwind GmbH')
      expect(print.text).toContain('Mutabık değiliz')
    }
    expect((await web.post(`/finance/balance-letters/${letter!.id}`, { version: String(letter!.version), status: 'disputed', answerBalance: '900,5', note: 'Ekstre istendi' })).status).toBe(303)
    expect(await q('finance.get-balance-letter', { id: letter!.id })).toMatchObject({ status: 'disputed', answerBalance: '900.50', currentBalance: '' })
    await invoice('10', '2026-10-15')
    expect((await web.get(`/finance/balance-letters/${letter!.id}`)).text).toContain('1.010,00 TRY borçlu')
    await expect(cmd('finance.create-balance-letters', { date: '2999-01-01', partnerIds: [partner] })).rejects.toThrow('İleri tarihli')
  })
})
