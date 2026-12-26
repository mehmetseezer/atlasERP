/** KDV beyanname hazırlığı, masraf merkezi raporu ve dağıtım şablonları (Modül Kitapçığı 17). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const YEAR = Number(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 4)) - 1

interface Doc {
  id: string
  version: number
}
interface VatReturn {
  version: number
  status: string
  output: string
  deduction: string
  carriedIn: string
  carriedInSource: string
  payable: string
  carriedOut: string
  problem: string
  rows: Array<{ section: string; kind: string; declared: string }>
  checks: Array<{ accountCode: string; difference: string }>
}
interface Recurring extends Doc {
  status: string
  postedCount: number
  installments: Array<{ amount: string; entry: { id: string; status: string } | null }>
}

describe('Genel muhasebe · KDV hazırlık, dağıtım ve masraf merkezi', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let partnerId: string
  let vat20: string
  let periods: Array<{ periodId: string }>
  let serial = 0

  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`${name}.v1`, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const bill = async (side: 'invoice' | 'vendor-bill', date: string, unitPrice: string) => {
    const d = await cmd(`finance.create-${side}`, { partnerId, ...(side === 'vendor-bill' ? { supplierInvoiceNo: `T-${++serial}` } : {}), invoiceDate: date, lines: [{ description: 'Hizmet', qty: '1', unitPrice, taxIds: [vat20] }] })
    return cmd(`finance.post-${side}`, { id: d.id, version: d.version })
  }
  const vat = (month: number) => q<VatReturn>('accounting.get-vat-return', { periodId: periods[month - 1]!.periodId })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance', 'accounting'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    partnerId = await withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner', { kind: 'company', name: 'Cari', countryCode: 'DE', foreignTaxId: 'DE300000001', roles: ['customer', 'supplier'] })).id)
    vat20 = (await q<Array<{ id: string; name: string }>>('base.list-taxes')).find((t) => t.name === 'KDV %20')!.id
    await cmd('accounting.open-fiscal-year', { year: YEAR, costSet: '7A' })
    periods = await q('accounting.list-vat-returns', { year: YEAR })
    await bill('vendor-bill', `${YEAR}-01-10`, '1000')
    await bill('invoice', `${YEAR}-01-15`, '400')
    await bill('invoice', `${YEAR}-02-15`, '1500')
    for (let i = 0; i < 3; i++) await harness.drainOutbox()
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('devir önceki kesin hazırlıktan gelir, defterle tutar ve kesinleşen tablo donar', async () => {
    const january = await vat(1)
    expect(january).toMatchObject({ status: 'none', output: '80.00', deduction: '200.00', payable: '0.00', carriedOut: '120.00', problem: '' })
    expect(january.checks.map((c) => c.difference)).toEqual(['0.00', '0.00'])
    const base = `/accounting/vat-returns/${periods[0]!.periodId}`
    expect((await web.post(`${base}/finalize`, { version: '0' })).status).toBe(303)
    expect(await vat(2)).toMatchObject({ carriedIn: '120.00', carriedInSource: 'previous', output: '300.00', payable: '180.00' })

    // Kesinleştikten sonra gelen belge ocak tablosunu değiştirmez.
    await bill('invoice', `${YEAR}-01-20`, '100')
    expect(await vat(1)).toMatchObject({ status: 'final', output: '80.00' })
    await expect(cmd('accounting.save-vat-return', { periodId: periods[0]!.periodId, version: 1, adjustments: [] })).rejects.toThrow('yeniden açın')
    expect((await web.post(`${base}/reopen`, { version: '1' })).status).toBe(303)
    expect(await vat(1)).toMatchObject({ status: 'draft', output: '100.00' })
  })

  it('elle satır ve elle devir eklenir, silinir; dışa aktarılır', async () => {
    const base = `/accounting/vat-returns/${periods[1]!.periodId}`
    expect((await web.post(`${base}/adjustments`, { version: '0', section: 'other', description: 'Zayi mal', base: '50', vat: '' })).status).toBe(422)
    expect((await web.post(`${base}/adjustments`, { version: '0', section: 'other', description: 'Zayi mal', base: '50', vat: '10,00' })).status).toBe(303)
    expect((await web.post(`${base}/carried`, { version: '1', carriedIn: '25' })).status).toBe(303)
    const changed = await vat(2)
    expect(changed).toMatchObject({ output: '310.00', carriedIn: '25.00', carriedInSource: 'manual', payable: '285.00' })
    expect(changed.checks[0]!.difference).toBe('-10.00')
    const page = await web.get(base)
    expect(page.text).toContain('Zayi mal')
    expect((await web.get(`${base}/export`)).text).toContain('Ödenecek KDV')
    expect((await web.post(`${base}/adjustments/0/delete`, { version: '2' })).status).toBe(303)
    expect((await vat(2)).output).toBe('300.00')
  })

  it('dağıtım fişleri aya kadar yazılır, ters kaydedilen ay yeniden yazılır; gider merkezde raporlanır', async () => {
    const parent = await cmd('accounting.create-cost-center', { code: 'GY', name: 'Yönetim', type: 'admin' })
    const center = await cmd('accounting.create-cost-center', { code: 'GY-1', name: 'Merkez ofis', type: 'admin', parentId: parent.id })
    const refused = await web.post('/accounting/recurring', { name: 'Hatalı', kind: 'expense', accountFrom: '120', accountTo: '770', total: '10', startMonth: `${YEAR}-01`, months: '2' })
    expect(refused.status).toBe(422)
    const opened = await web.post('/accounting/recurring', { name: 'Sigorta', kind: 'expense', accountFrom: '180', accountTo: '770', costCenterId: center.id, total: '100', startMonth: `${YEAR}-01`, months: '3' })
    expect(opened.status).toBe(303)
    const [{ id }] = await q<[Doc]>('accounting.list-recurring-entries')
    const get = () => q<Recurring>('accounting.get-recurring-entry', { id })

    const run = await web.post('/accounting/recurring/run', { until: `${YEAR}-02` })
    expect(run.text).toContain('2 fiş kesinleşti')
    expect((await web.post('/accounting/recurring/run', { until: `${YEAR}-02` })).text).toContain('yazılmamış taksit yok')
    const two = await get()
    expect(two).toMatchObject({ postedCount: 2, status: 'active' })
    await expect(cmd('accounting.delete-recurring-entry', { id })).rejects.toThrow('silinemez')

    const entry = await q<Doc>('accounting.get-journal-entry', { id: two.installments[1]!.entry!.id })
    await cmd('accounting.reverse-journal-entry', { id: entry.id, version: entry.version, reason: 'deneme', date: `${YEAR}-02-28` })
    expect((await get()).postedCount).toBe(1)

    // Onay eşiğindeki tutar taslak kalır; kapalı ay atlanır.
    const settings = await q<{ version: number }>('accounting.get-settings')
    await cmd('accounting.update-settings', { approvalThreshold: '30', version: settings.version })
    const march = (await q<Array<{ periods: Array<Doc & { startDate: string }> }>>('accounting.list-fiscal-years'))[0]!.periods.find((p) => p.startDate === `${YEAR}-03-01`)!
    await cmd('accounting.lock-period', { id: march.id, version: march.version, mode: 'full' })
    const result = await cmd<{ posted: number; drafts: number; skipped: Array<{ reason: string }> }>('accounting.run-recurring-entries', { until: `${YEAR}-03` })
    expect(result).toMatchObject({ posted: 0, drafts: 1 })
    expect(result.skipped[0]!.reason).toContain('kilitli')
    expect((await web.get(`/accounting/recurring/${id}`)).text).toContain('Taslak')

    const report = await q<{ total: string; rows: Array<{ code: string; own: string; total: string }> }>('accounting.get-cost-center-report', { from: `${YEAR}-01-01`, to: `${YEAR}-12-31` })
    const row = (code: string) => report.rows.find((r) => r.code === code)
    expect(row('GY-1')).toMatchObject({ own: two.installments[0]!.amount, total: two.installments[0]!.amount })
    expect(row('GY')).toMatchObject({ own: '0.00', total: two.installments[0]!.amount })
    // Alış faturasının gideri merkezsizdir.
    expect(row('')).toMatchObject({ own: '1000.00' })
    expect((await web.get(`/accounting/cost-center-report?from=${YEAR}-01-01&to=${YEAR}-12-31`)).text).toContain('Masraf merkezi yazılmamış')
    expect((await web.get('/accounting/recurring/new')).status).toBe(200)
    expect((await web.get('/accounting/vat-returns')).status).toBe(200)
  })
})
