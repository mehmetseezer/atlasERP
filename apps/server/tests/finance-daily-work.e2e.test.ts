/** Finansçının günlük işi (ADR-0081): tahsilat takibi, ödenecekler, ödemesi durdurulan fatura ve düzenli ödemeler. */
import { localDate } from '@atlas/sdk'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
interface Doc {
  id: string
  version: number
}
interface Row {
  partnerId: string
  state: string
  needsCall: boolean
  overdue: string
  last: { promiseKept: boolean | null; promiseAmount: string } | null
}
interface Payables {
  available: string
  shortOn: string | null
  held: string
  rows: Array<{ kind: string; id: string; title: string; dueDate: string; amount: string; remaining: string | null; holdReason: string }>
}
interface Plan extends Doc {
  dueDate: string
  isActive: boolean
}

describe('Finans · günlük iş', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let bank: string
  let serial = 400000000
  const today = localDate(new Date())
  const day = (offset: number) => new Date(Date.parse(today) + offset * 86_400_000).toISOString().slice(0, 10)

  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`${name}.v1`, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const partner = async (name: string, role: 'customer' | 'supplier') =>
    withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner', { kind: 'company', name, countryCode: 'DE', foreignTaxId: `DE${++serial}`, roles: [role], email: `cari${serial}@ornek.test`, phone: '+90 212 555 10 10' })).id)
  const post = async (name: 'invoice' | 'vendor-bill', input: Record<string, unknown>, amount: string) => {
    const d = await cmd(`finance.create-${name}`, { ...input, lines: [{ description: 'Hizmet', qty: '1', unitPrice: amount }] })
    return cmd(`finance.post-${name}`, { id: d.id, version: d.version })
  }
  const sale = (partnerId: string, amount: string, due: number) => post('invoice', { partnerId, invoiceDate: day(-60), dueDate: day(due) }, amount)
  const bill = (partnerId: string, amount: string, due: number) => post('vendor-bill', { partnerId, supplierInvoiceNo: `T-${++serial}`, invoiceDate: day(-60), dueDate: day(due) }, amount)
  const receive = (partnerId: string, amount: string) => cmd('finance.register-payment', { direction: 'in', partnerId, amount, date: today, method: 'bank', bankAccountId: bank })
  const collection = async (id: string) => (await q<Row[]>('finance.list-collections')).find((r) => r.partnerId === id)
  const payables = (days = 30) => q<Payables>('finance.get-payables', { days })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance'], env: { ATLAS_MAIL_TRANSPORT: 'log' } })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    bank = (await cmd('finance.create-bank-account', { code: 'BNK', name: 'Ana hesap', currencyCode: 'TRY', iban: 'TR330006100519786457841326' })).id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('gecikmiş müşteri aranacaklara girer; söz verince çıkar, para gelince söz tutulmuş sayılır', async () => {
    const c = await partner('Geciken Müşteri', 'customer')
    await sale(c, '1000', -10)
    await sale(c, '500', 20)
    expect(await collection(c)).toMatchObject({ state: 'new', needsCall: true, overdue: '1000.00', last: null })
    const page = await web.get(`/finance/partners/${c}`)
    expect(page.text).toContain('Gecikmiş alacak için henüz aranmadı')

    // Söz günü yazılmadan söz kaydedilmez; form girilen değerlerle döner.
    const missing = await web.post(`/finance/partners/${c}/notes`, { channel: 'call', result: 'promised', note: 'haftaya' })
    expect(missing.status).toBe(422)
    expect(missing.text).toContain('söz verilen günü yazın')
    expect((await web.post(`/finance/partners/${c}/notes`, { channel: 'call', result: 'promised', promiseDate: day(5) })).status).toBe(303)
    expect(await collection(c)).toMatchObject({ state: 'promised', needsCall: false, last: { promiseAmount: '1000.00', promiseKept: false } })

    // Nakit akışta gecikmiş alacak söz gününe taşınır, gecikmiş sütununda kalmaz.
    expect((await q<{ overdue: { receivables: string } }>('finance.get-cash-flow', { withOverdue: false })).overdue.receivables).toBe('0.00')

    await receive(c, '400')
    expect(await collection(c)).toMatchObject({ state: 'promised', overdue: '600.00' })
    await receive(c, '600')
    expect(await collection(c)).toBeUndefined()
    const account = await q<{ state: string | null; notes: Array<{ promiseKept: boolean }> }>('finance.get-partner-account', { id: c })
    expect(account.state).toBeNull()
    expect(account.notes[0]!.promiseKept).toBe(true)
  })

  it('hatırlatma açık fatura listesiyle gider ve görüşme geçmişine yazılır', async () => {
    const c = await partner('Hatırlatılan Müşteri', 'customer')
    await sale(c, '250', -3)
    const pdf = await web.get(`/finance/partners/${c}/open-items-pdf`)
    expect(pdf.headers.get('content-type')).toContain('application/pdf')
    const draft = await q<{ canSend: boolean; recipient: string; subject: string; body: string }>('finance.get-reminder-draft', { partnerId: c })
    expect(draft.canSend).toBe(true)
    expect(draft.body).toContain('250,00')
    const { recipient, subject, body } = draft
    expect((await web.post(`/finance/partners/${c}/reminder`, { recipient, subject, body })).status).toBe(303)
    expect(await collection(c)).toMatchObject({ state: 'waiting', needsCall: false })
  })

  it('ödemesi durdurulan fatura ödeneceklerden düşülmez, önerilmez ve ödenemez; açılınca ödenir', async () => {
    const s = await partner('İtirazlı Tedarikçi', 'supplier')
    const b = await bill(s, '300', -5)
    await bill(s, '200', 4)
    expect((await payables()).rows.filter((r) => r.kind === 'bill')).toHaveLength(2)
    expect((await web.post(`/finance/bills/${b.id}/actions/hold`, { holdReason: 'Eksik geldi' })).status).toBe(303)
    const held = await payables()
    expect(held.held).toBe('300.00')
    expect(held.rows.find((r) => r.id === b.id)).toMatchObject({ holdReason: 'Eksik geldi', remaining: null })
    const pay = (invoiceId: string) => cmd('finance.register-payment', { direction: 'out', partnerId: s, amount: '300', date: today, method: 'bank', bankAccountId: bank, allocations: [{ invoiceId, amount: '300' }] })
    await expect(pay(b.id)).rejects.toThrow()
    await expect(cmd('finance.create-payment-run', { bankAccountId: bank, dueUntil: today })).rejects.toThrow('ödenmemiş')
    expect((await web.get(`/finance/bills/${b.id}`)).text).toContain('Ödemesi durduruldu')
    expect((await web.post(`/finance/bills/${b.id}/actions/release`, {})).status).toBe(303)
    await pay(b.id)
    expect((await payables()).rows.some((r) => r.id === b.id)).toBe(false)
  })

  it('kalan para vade sırasıyla azalır; yetmediği gün söylenir', async () => {
    const s = await partner('Büyük Tedarikçi', 'supplier')
    const before = await payables()
    await bill(s, String(Math.ceil(Number(before.available)) + 1000), 9)
    const after = await payables()
    expect(after.shortOn).toBe(day(9))
    const left = after.rows.map((r) => Number(r.remaining))
    expect(left).toEqual([...left].sort((a, b) => b - a))
    const page = await web.get('/finance/payables')
    expect(page.text).toContain('gününde ödenirse para')
  })

  it('düzenli ödeme günü gelince ödenir, fişi yazılır ve sonraki aya geçer', async () => {
    const created = await web.post('/finance/planned-payments', { kind: 'entry', name: 'SGK primi', purpose: 'social_security', amount: '120,50', frequency: 'monthly', nextDate: day(1), account: `bank:${bank}` })
    expect(created.status).toBe(303)
    const plan = (await q<Plan[]>('finance.list-planned-payments'))[0]!
    expect((await payables(7)).rows.find((r) => r.kind === 'planned')).toMatchObject({ id: plan.id, amount: '120.50', dueDate: day(1) })
    const wrong = await web.post(`/finance/planned-payments/${plan.id}/actions/pay`, { amount: '0', account: `bank:${bank}` })
    expect(wrong.status).toBe(422)
    expect((await web.post(`/finance/planned-payments/${plan.id}/actions/pay`, { amount: '130', account: `bank:${bank}`, date: today })).status).toBe(303)
    const entries = await q<Array<{ amount: string; purpose: string; status: string }>>('finance.list-cash-entries')
    expect(entries.find((e) => e.purpose === 'social_security')).toMatchObject({ amount: '130.00', status: 'posted' })
    const next = await q<Plan>('finance.get-planned-payment', { id: plan.id })
    expect(next.dueDate > day(25)).toBe(true)
    await cmd('finance.skip-planned-payment', { id: plan.id, version: next.version })
    expect((await q<Plan>('finance.get-planned-payment', { id: plan.id })).dueDate > next.dueDate).toBe(true)
  })

  it('kredi taksitinde anapara kredi hesabına, faiz gidere yazılır', async () => {
    const loan = (await cmd('finance.create-bank-account', { code: 'KRD', name: 'Araç kredisi', currencyCode: 'TRY', type: 'loan' })).id
    const plan = await cmd<Plan>('finance.create-planned-payment', { kind: 'loan', name: 'Taksit', loanAccountId: loan, amount: '1000', frequency: 'once', nextDate: today })
    await expect(cmd('finance.pay-planned-payment', { id: plan.id, version: plan.version, amount: '1000', interest: '1001', bankAccountId: bank })).rejects.toThrow()
    const paid = await cmd<{ cashEntryIds: string[]; nextDate: string }>('finance.pay-planned-payment', { id: plan.id, version: plan.version, amount: '1000', interest: '300', bankAccountId: bank })
    expect(paid).toMatchObject({ nextDate: '', cashEntryIds: [expect.any(String), expect.any(String)] })
    expect(await q('finance.get-bank-account', { id: loan })).toMatchObject({ balance: '700.00' })
    expect((await q<Plan>('finance.get-planned-payment', { id: plan.id })).isActive).toBe(false)
  })

  it('faturası gelen kira o ay ikinci kez sayılmaz', async () => {
    const s = await partner('Plaza Yönetim', 'supplier')
    const plan = await cmd<Plan>('finance.create-planned-payment', { kind: 'partner', name: 'Kira', partnerId: s, amount: '5000', frequency: 'monthly', nextDate: today })
    expect(plan.dueDate).toBe(today)
    await post('vendor-bill', { partnerId: s, supplierInvoiceNo: `T-${++serial}`, invoiceDate: today, dueDate: today }, '5000')
    expect((await q<Plan>('finance.get-planned-payment', { id: plan.id })).dueDate.slice(0, 7) > today.slice(0, 7)).toBe(true)
    await expect(cmd('finance.pay-planned-payment', { id: plan.id, version: plan.version, amount: '5000', bankAccountId: bank })).rejects.toThrow('fatura')
  })

  it('sayfalar açılır', async () => {
    const plans = await q<Plan[]>('finance.list-planned-payments')
    for (const path of ['/finance/workspace', '/finance/collections', '/finance/collections?show=all', '/finance/payables?days=90', '/finance/planned-payments', '/finance/planned-payments/new?kind=loan', '/finance/planned-payments/new?kind=partner', ...plans.map((p) => `/finance/planned-payments/${p.id}`), '/finance/reports/cash-flow', '/finance/settings'])
      expect((await web.get(path)).status, path).toBe(200)
  })
})
