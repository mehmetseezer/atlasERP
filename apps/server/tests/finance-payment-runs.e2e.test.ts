/** Ödeme önerisi (Modül Kitapçığı finance, "Tahsilat ve ödeme"): öneri, seçim, toplu ödeme ve talimat dosyası. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const IBAN = { own: 'TR330006100519786457841326', a: 'TR320010009999901234567890' }

interface Doc {
  id: string
  version: number
}
interface Run extends Doc {
  number: string
  status: string
  total: string
  partners: Array<{
    partnerId: string
    offset: string
    payment: { id: string; status: string } | null
    lines: Array<{ id: string; invoiceId: string; amount: string; residual: string; selected: boolean }>
  }>
}

describe('Finans · ödeme önerisi', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let bank: string
  let a: string
  let b: string
  let serial = 300000000

  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`${name}.v1`, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const supplier = async (name: string) =>
    withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner', { kind: 'company', name, countryCode: 'DE', foreignTaxId: `DE${++serial}`, roles: ['supplier'] })).id)
  const bill = async (partnerId: string, amount: string, dueDate: string) => {
    const d = await cmd('finance.create-vendor-bill', { partnerId, supplierInvoiceNo: `T-${++serial}`, invoiceDate: '2026-10-01', dueDate, lines: [{ description: 'Hizmet', qty: '1', unitPrice: amount }] })
    return (await cmd('finance.post-vendor-bill', { id: d.id, version: d.version })).id
  }
  const residual = async (id: string) => (await q<{ residual: string }>('finance.get-vendor-bill', { id })).residual

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme & Oğulları A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    bank = (await cmd('finance.create-bank-account', { code: 'BNK', name: 'Ana hesap', currencyCode: 'TRY', iban: IBAN.own })).id
    a = await supplier('Tedarikçi A')
    b = await supplier('Tedarikçi B')
    await cmd('contacts.save-partner-bank-account', { partnerId: a, iban: IBAN.a, currencyCode: 'TRY', isDefault: true })
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('vadesi gelen faturalar önerilir; seçim ve kısmi tutarla cari başına tek ödeme yazılır, dosya yalnızca geçerli ödemeleri içerir', async () => {
    const [a1, a2, a3, b1] = [await bill(a, '100', '2026-10-10'), await bill(a, '200', '2026-10-15'), await bill(a, '50', '2026-12-31'), await bill(b, '70', '2026-10-10')]
    const opened = await web.post('/finance/payment-runs', { bankAccountId: bank, dueUntil: '2026-10-20', date: '2026-10-20' })
    expect(opened.status).toBe(303)
    const id = (await q<Doc[]>('finance.list-payment-runs'))[0]!.id
    const run = await q<Run>('finance.get-payment-run', { id })
    expect(run).toMatchObject({ status: 'draft', total: '370.00' })
    const lines = run.partners.flatMap((p) => p.lines)
    expect(lines.map((l) => l.invoiceId).sort()).toEqual([a1, a2, b1].sort())
    expect(await residual(a1)).toBe('100.00')
    // Taslaktaki fatura ikinci öneriye girmez.
    await expect(cmd('finance.create-payment-run', { bankAccountId: bank, dueUntil: '2026-10-20' })).rejects.toThrow('ödenmemiş')
    const page = await web.get(`/finance/payment-runs/${id}`)
    expect(page.text).toContain('Tedarikçi B')
    expect(page.text).toContain('IBAN yok')

    const line = (invoice: string) => lines.find((l) => l.invoiceId === invoice)!.id
    const form = (amount: string) => ({ version: String(run.version), date: '2026-10-20', action: 'post', [`pick_${line(a1)}`]: '1', [`amount_${line(a1)}`]: '100', [`pick_${line(a2)}`]: '1', [`amount_${line(a2)}`]: amount, [`amount_${line(b1)}`]: '70' })
    const high = await web.post(`/finance/payment-runs/${id}`, form('250'))
    expect(high.status).toBe(422)
    expect(high.text).toContain('açık tutar')
    expect((await web.post(`/finance/payment-runs/${id}`, form('150,50'))).status).toBe(303)

    const posted = await q<Run>('finance.get-payment-run', { id })
    expect(posted).toMatchObject({ status: 'posted', total: '250.50' })
    expect(await Promise.all([a1, a2, a3, b1].map(residual))).toEqual(['0.00', '49.50', '50.00', '70.00'])
    const payment = posted.partners.find((p) => p.partnerId === a)!.payment!
    expect(await q('finance.get-payment', { id: payment.id })).toMatchObject({ status: 'posted', amount: '250.50', reference: posted.number })

    const xml = await web.get(`/finance/payment-runs/${id}/file?format=pain001`)
    expect(xml.text).toContain('Acme &amp; Oğulları A.Ş.')
    expect(xml.text).toContain(`<IBAN>${IBAN.a}</IBAN>`)
    expect(xml.text).toContain('<CtrlSum>250.50</CtrlSum>')
    expect((await web.get(`/finance/payment-runs/${id}/file?format=csv`)).text).toContain('250,50')

    const p = await q<Doc>('finance.get-payment', { id: payment.id })
    await cmd('finance.cancel-payment', { id: p.id, version: p.version, reason: 'Banka geri çevirdi' })
    expect((await web.get(`/finance/payment-runs/${id}/file?format=csv`)).text).toContain('geçerli ödemesi yok')
  })

  it('nakit akış: açık faturalar vadesine göre döneme girer, bakiye banka hesabından başlar', async () => {
    const flow = await q<{ opening: string; periods: Array<{ closing: string }>; overdue: { payables: string } }>('finance.get-cash-flow')
    expect(flow.opening).toBe('0.00')
    expect(flow.periods).toHaveLength(13)
    expect(Number(flow.overdue.payables)).toBeGreaterThanOrEqual(370)
    const page = await web.get('/finance/reports/cash-flow?unit=month&overdue=0')
    expect(page.text).toContain('Satıcı borçları')
    expect((await web.get('/finance/reports/cash-flow/export')).text).toContain('Tahmini bakiye')
  })

  it('IBAN eksikse talimat dosyası verilmez; taslak silinir, mahsup edilebilir avans görünür', async () => {
    const advance = await cmd('finance.create-payment', { direction: 'out', partnerId: b, date: '2026-09-01', bankAccountId: bank, amount: '30', isAdvance: true })
    await cmd('finance.post-payment', { id: advance.id, version: advance.version })
    const first = await cmd<Run>('finance.create-payment-run', { bankAccountId: bank, dueUntil: '2026-10-20', date: '2026-10-21' })
    expect(first.partners.find((p) => p.partnerId === b)!.offset).toBe('30.00')
    expect((await web.post(`/finance/payment-runs/${first.id}/delete`, {})).status).toBe(303)
    const run = await cmd<Run>('finance.create-payment-run', { bankAccountId: bank, dueUntil: '2026-10-20', date: '2026-10-21' })
    await cmd('finance.post-payment-run', { id: run.id, version: run.version })
    await expect(q('finance.get-payment-run-file', { id: run.id, format: 'csv' })).rejects.toThrow('Tedarikçi B')
    await expect(cmd('finance.delete-payment-run', { id: run.id })).rejects.toThrow('kesinleşmiş')
  })
})
