/** Serbest meslek makbuzu ve gider pusulası: stopaj, cari, KDV indirimi, muhasebe fişi ve ödeme önerisi. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Doc {
  id: string
  version: number
  number: string
  type: string
  totals: { subtotal: string; tax: string; withholding: string; payable: string }
}
interface Entry {
  description: string
  lines: Array<{ accountCode: string; debit: string; credit: string }>
}

describe('Finans · serbest meslek makbuzu ve gider pusulası', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let partnerId: string
  let taxes: Array<{ id: string; type: string; name: string }>

  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`${name}.v1`, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const tax = (name: string) => taxes.find((t) => t.name.startsWith(name))!.id

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance', 'accounting'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    partnerId = await withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner', { kind: 'company', name: 'Danışman', countryCode: 'DE', foreignTaxId: 'DE300000001', roles: ['supplier'] })).id)
    taxes = await q('base.list-taxes')
    await cmd('accounting.open-fiscal-year', { year: 2026, costSet: '7A' })
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('makbuzda KDV eklenir, stopaj düşülür; 320, 191 ve 360 hesaplarına yazılır', async () => {
    const opened = await web.post('/finance/bills', { partnerId, document: 'freelance', invoiceDate: '2026-10-05', supplierInvoiceNo: 'M-1' })
    expect(opened.status).toBe(303)
    const [draft] = await q<Doc[]>('finance.list-vendor-bills', { type: 'freelance' })
    await web.post(`/finance/bills/${draft!.id}/lines`, { description: 'Danışmanlık', qty: '1', unitPrice: '1000', taxId: tax('KDV %20'), stopajId: tax('Stopaj %20') })
    const filled = await q<Doc>('finance.get-vendor-bill', { id: draft!.id })
    expect(filled.totals).toMatchObject({ subtotal: '1000.00', tax: '200.00', withholding: '200.00', payable: '1000.00' })
    const posted = await cmd('finance.post-vendor-bill', { id: filled.id, version: filled.version })
    expect(posted.number).toMatch(/^SMM-2026-/)
    await harness.drainOutbox()

    const vat = await q<{ totals: { input: string } }>('finance.get-vat-report', { from: '2026-10-01', to: '2026-10-31' })
    expect(vat.totals.input).toBe('200.00')
    const page = await web.get('/finance/bills?type=freelance')
    expect(page.text).toContain(posted.number)

    const [entry] = await q<Entry[]>('accounting.get-entries-by-source', { module: 'finance', type: 'invoice', id: posted.id })
    const by = Object.fromEntries(entry!.lines.map((l) => [l.accountCode.slice(0, 3), l.debit === '0.00' ? `A${l.credit}` : `B${l.debit}`]))
    expect(by).toMatchObject({ '320': 'A1000.00', '191': 'B200.00', '360': 'A200.00' })
    // Makbuzun iadesi yoktur; aynı makbuz ikinci kez kaydedilmez.
    await expect(cmd('finance.create-vendor-return-invoice', { invoiceId: posted.id })).rejects.toThrow('iade faturası açılmaz')
    const again = await cmd('finance.create-vendor-bill', { partnerId, document: 'freelance', invoiceDate: '2026-10-06', supplierInvoiceNo: 'm-1', lines: [{ description: 'x', qty: '1', unitPrice: '1' }] })
    await expect(cmd('finance.post-vendor-bill', { id: again.id, version: again.version })).rejects.toThrow('zaten kayıtlı')
  })

  it('gider pusulasında KDV reddedilir, karşı taraf numarası aranmaz ve ödeme önerisine girer', async () => {
    const base = { partnerId, document: 'expense_slip', invoiceDate: '2026-10-07', dueDate: '2026-10-07' }
    const line = { description: 'Hurda', qty: '1', unitPrice: '500' }
    await expect(cmd('finance.create-vendor-bill', { ...base, lines: [{ ...line, taxIds: [tax('KDV %20')] }] })).rejects.toThrow()
    const slip = await cmd('finance.create-vendor-bill', { ...base, lines: [{ ...line, taxIds: [tax('Stopaj %2 ')] }] })
    expect(slip.totals).toMatchObject({ tax: '0.00', withholding: '10.00', payable: '490.00' })
    const posted = await cmd('finance.post-vendor-bill', { id: slip.id, version: slip.version })
    expect(posted.number).toMatch(/^GP-2026-/)
    const form = (await web.get(`/finance/bills/new?document=expense_slip`)).text
    expect(form).toContain('Yeni gider pusulası')
    expect(form).not.toContain('Tedarikçi fatura no')
    const bank = await cmd('finance.create-bank-account', { code: 'BNK', name: 'Ana hesap', currencyCode: 'TRY', iban: 'TR330006100519786457841326' })
    const run = await cmd<{ partners: Array<{ lines: Array<{ invoiceId: string }> }> }>('finance.create-payment-run', { bankAccountId: bank.id, dueUntil: '2026-10-31', date: '2026-10-31' })
    expect(run.partners.flatMap((p) => p.lines.map((l) => l.invoiceId))).toContain(posted.id)
  })
})
