/** Kur farkı ve dönem sonu değerleme (Modül Kitapçığı finance, iş kuralları 8 ve 9, kabul 5): cari hareket, fatura ve muhasebe fişi. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const THIS_YEAR = Number(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 4))
const Y = THIS_YEAR - 1

interface Doc {
  id: string
  version: number
}
interface Entry extends Doc {
  date: string
  lines: Array<{ accountCode: string; debit: string; credit: string }>
}
interface Difference {
  id: string
  number: string
  partnerId: string
  amount: string
  status: string
  canInvoice: boolean
  invoice: { id: string } | null
}
interface Preview {
  currencies: Array<{ problem: string; gain: string; loss: string; lines: Array<{ kind: string; amountCurrency: string; carrying: string; valued: string; difference: string }> }>
}

describe('Finans · kur farkı ve değerleme', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let bank: string
  let vat20: string
  let serial = 200000000

  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`${name}.v1`, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const settle = async () => {
    for (let i = 0; i < 3; i++) expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
  }
  const lines = (e: Entry) => e.lines.map((l) => `${l.accountCode} ${Number(l.debit) ? `B ${l.debit}` : `A ${l.credit}`}`).sort()
  const entries = async (type: string, id: string) => {
    await settle()
    return (await q<Entry[]>('accounting.get-entries-by-source', { module: 'finance', type, id })).sort((a, b) => a.date.localeCompare(b.date))
  }
  const partner = async (name: string, roles: string[]) =>
    withInvoiceAddress(
      harness,
      companyId,
      (await cmd('contacts.create-partner', { kind: 'company', name, countryCode: 'DE', foreignTaxId: `DE${++serial}`, roles })).id
    )
  const invoice = async (partnerId: string, net: string, date: string, bill = false) => {
    const input = { partnerId, invoiceDate: date, dueDate: date, currencyCode: 'EUR', lines: [{ description: 'Hizmet', qty: '1', unitPrice: net, taxIds: [vat20] }] }
    const kind = bill ? 'vendor-bill' : 'invoice'
    const d = await cmd(`finance.create-${kind}`, bill ? { ...input, supplierInvoiceNo: `T-${++serial}` } : input)
    return cmd(`finance.post-${kind}`, { id: d.id, version: d.version })
  }
  const pay = async (partnerId: string, amount: string, date: string, direction = 'in') => {
    const d = await cmd('finance.create-payment', { direction, partnerId, date, bankAccountId: bank, amount })
    return cmd<Doc & { settlements: Array<{ id: string; fxDiff: string }> }>('finance.post-payment', { id: d.id, version: d.version })
  }
  const balance = async (partnerId: string) => (await q<{ balance: string }>('finance.get-partner-balance', { partnerId })).balance
  const differences = async (partnerId: string) =>
    (await q<{ rows: Difference[] }>('finance.get-fx-differences', { from: `${Y}-01-01`, to: `${THIS_YEAR}-12-31` })).rows.filter((r) => r.partnerId === partnerId)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance', 'accounting'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    for (const year of [Y, THIS_YEAR]) await cmd('accounting.open-fiscal-year', { year, costSet: '7A' })
    for (const [date, rate] of [
      [`${Y}-03-01`, '35'],
      [`${Y}-03-15`, '36'],
      [`${Y}-03-31`, '37'],
      [`${Y}-04-15`, '34'],
      [`${Y}-04-30`, '38'],
    ])
      for (const type of ['buying', 'selling']) await cmd('base.set-currency-rate', { currencyCode: 'EUR', date, type, rate })
    vat20 = (await q<Array<{ id: string; type: string; isActive: boolean; scope: string; rate: { numerator: number; denominator: number } }>>('base.list-taxes')).find(
      (t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator
    )!.id
    bank = (await cmd('finance.create-bank-account', { code: 'BNK-EUR', name: 'Euro hesabı', currencyCode: 'EUR' })).id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kapatma farkı cariye ve 646 hesabına yazılır; faturası kaydın yerini alır, iptali kaydı geri getirir', async () => {
    const c = await partner('Döviz Müşteri', ['customer'])
    await invoice(c, '1000', `${Y}-03-01`)
    const receipt = await pay(c, '1200', `${Y}-03-15`)
    expect(receipt.settlements).toMatchObject([{ fxDiff: '1200.00' }])
    expect(await balance(c)).toBe('0.00')
    const [d] = await differences(c)
    expect(d).toMatchObject({ amount: '1200.00', status: 'posted', canInvoice: true })
    const [posted] = await entries('fx_difference', d!.id)
    expect(lines(posted!)).toEqual(['120 B 1200.00', '646 A 1200.00'])

    const opened = await web.post(`/finance/reports/fx/${d!.id}/invoice`, {})
    expect(opened.status).toBe(303)
    const invoiceId = (await differences(c))[0]!.invoice!.id
    const draft = await q<Doc & { totals: { payable: string }; currencyCode: string }>('finance.get-invoice', { id: invoiceId })
    expect(draft).toMatchObject({ currencyCode: 'TRY', totals: { payable: '1200.00' } })
    await expect(cmd('finance.undo-reconciliation', { id: receipt.settlements[0]!.id })).rejects.toThrow('faturası var')
    const live = await cmd<Doc & { paymentState: string }>('finance.post-invoice', { id: invoiceId, version: draft.version })
    expect(live.paymentState).toBe('paid')
    expect(await balance(c)).toBe('0.00')
    expect(await q('finance.get-open-items', { partnerId: c })).toEqual([])
    expect((await differences(c))[0]).toMatchObject({ status: 'invoiced', canInvoice: false })
    expect(lines((await entries('invoice', invoiceId))[0]!)).toEqual(['120 B 1200.00', '391 A 200.00', '646 A 1000.00'])
    expect(await entries('fx_difference', d!.id)).toHaveLength(2)

    await cmd('finance.cancel-invoice', { id: invoiceId, version: live.version, reason: 'Hatalı' })
    expect(await balance(c)).toBe('0.00')
    expect(await entries('fx_difference', d!.id)).toHaveLength(3)
    await cmd('finance.undo-reconciliation', { id: receipt.settlements[0]!.id })
    expect(await differences(c)).toEqual([])
    expect(await balance(c)).toBe('-1200.00')
    const all = (await entries('fx_difference', d!.id)).flatMap((e) => e.lines.filter((l) => l.accountCode === '646'))
    expect(all.reduce((s, l) => s + Number(l.credit) - Number(l.debit), 0)).toBe(0)
  })

  it('satıcıya yüksek kurdan ödeme 656 gideridir; yalnızca müşteri olan carinin gider farkına da alış faturası açılır', async () => {
    const s = await partner('Döviz Tedarikçi', ['supplier'])
    await invoice(s, '100', `${Y}-03-01`, true)
    await pay(s, '120', `${Y}-03-15`, 'out')
    const [d] = await differences(s)
    expect(d!.amount).toBe('-120.00')
    expect(lines((await entries('fx_difference', d!.id))[0]!)).toEqual(['320 A 120.00', '656 B 120.00'])
    expect(await balance(s)).toBe('0.00')

    const c = await partner('Kur Düşen Müşteri', ['customer'])
    await invoice(c, '100', `${Y}-03-31`)
    await pay(c, '120', `${Y}-04-15`)
    const [loss] = await differences(c)
    expect(loss!.amount).toBe('-360.00')
    const { invoiceId, type } = await cmd<{ invoiceId: string; type: string }>('finance.create-fx-invoice', { id: loss!.id })
    expect(type).toBe('purchase')
    const bill = await q<Doc>('finance.get-vendor-bill', { id: invoiceId })
    const updated = await cmd<Doc>('finance.update-vendor-bill', { id: invoiceId, version: bill.version, partnerId: c, invoiceDate: `${Y}-04-15`, currencyCode: 'TRY', supplierInvoiceNo: 'KF-1' })
    await cmd('finance.post-vendor-bill', { id: invoiceId, version: updated.version })
    expect(lines((await entries('invoice', invoiceId))[0]!)).toEqual(['120 A 360.00', '191 B 60.00', '656 B 300.00'])
    expect(await balance(c)).toBe('0.00')
  })

  it('dönem sonu değerlemesi: cari farkı ertesi gün geri alınır, banka farkı kalıcıdır', async () => {
    const c = await partner('Açık Bakiyeli Müşteri', ['customer'])
    const i = await invoice(c, '1000', `${Y}-03-01`)
    const preview = await q<Preview>('finance.preview-fx-revaluation', { date: `${Y}-03-31` })
    const rows = preview.currencies[0]!.lines
    expect(rows.find((l) => l.kind === 'customer' && l.carrying === '42000.00')).toMatchObject({ amountCurrency: '1200.00', valued: '44400.00', difference: '2400.00' })
    // 1.200 tahsilat − 120 ödeme, ikisi de 36 kurdan
    expect(rows.find((l) => l.kind === 'bank')).toMatchObject({ amountCurrency: '1080.00', carrying: '38880.00', valued: '39960.00', difference: '1080.00' })

    const page = await web.get(`/finance/fx-revaluations?date=${Y}-03-31`)
    expect(page.text).toContain('Açık Bakiyeli Müşteri')
    expect((await web.post('/finance/fx-revaluations', { date: `${Y}-03-31` })).status).toBe(303)
    const [r] = await q<Doc[]>('finance.list-fx-revaluations')
    const [entry] = await entries('fx_revaluation', r!.id)
    expect(entry!.date).toBe(`${Y}-03-31`)
    expect(lines(entry!)).toContain('102 B 1080.00')
    const [back] = await entries('fx_revaluation_reversal', r!.id)
    expect(back!.date).toBe(`${Y}-04-01`)
    expect(back!.lines.every((l) => l.accountCode !== '102')).toBe(true)

    // Tahsilatta fark belge kurundan hesaplanır; değerleme ikinci kez yazılmaz.
    await pay(c, '1200', `${Y}-04-15`)
    expect((await differences(c))[0]!.amount).toBe('-1200.00')
    expect(await q('finance.get-invoice', { id: i.id })).toMatchObject({ paymentState: 'paid' })

    // Sonraki değerlemede bankanın defter değeri öncekini içerir.
    const next = (await q<Preview>('finance.preview-fx-revaluation', { date: `${Y}-04-30` })).currencies[0]!
    const b = next.lines.find((l) => l.kind === 'bank')!
    // 1.080 (37) + 120 (34, önceki testten) + 1.200 (34)
    expect(b).toMatchObject({ amountCurrency: '2400.00', carrying: '84840.00', valued: '91200.00', difference: '6360.00' })
    await cmd('finance.post-fx-revaluation', { date: `${Y}-04-30` })
    await expect(cmd('finance.cancel-fx-revaluation', { id: r!.id, version: r!.version, reason: 'x' })).rejects.toThrow('önce')
    await expect(cmd('finance.post-fx-revaluation', { date: `${Y}-04-30` })).rejects.toThrow('değerlemesi var')
    const last = (await q<Doc[]>('finance.list-fx-revaluations'))[0]!
    expect((await web.post(`/finance/fx-revaluations/${last.id}/cancel`, { version: String(last.version), reason: 'Kur düzeltilecek' })).status).toBe(303)
    expect((await web.get(`/finance/fx-revaluations/${last.id}`)).text).toContain('Kur düzeltilecek')
    const undone = await entries('fx_revaluation', last.id)
    expect(undone).toHaveLength(2)
    expect(undone[1]!.date).toBe(`${Y}-04-30`)
  })

  it('rapor ekranı ve dışa aktarım', async () => {
    const page = await web.get(`/finance/reports/fx?from=${Y}-01-01&to=${Y}-12-31`)
    expect(page.text).toContain('Döviz Tedarikçi')
    expect(page.text).toContain('Taslak aç')
    expect((await web.get(`/finance/reports/fx/export?from=${Y}-01-01&to=${Y}-12-31`)).text).toContain('Kur farkı (TRY)')
  })
})
