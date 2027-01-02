/** Ay kapanışı, defter mutabakatı, vergi takvimi, açılış aktarma ve hatırlatmalar (ADR-0082). */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
const YEAR = Number(TODAY.slice(0, 4)) - 1

interface Doc {
  id: string
  version: number
}
interface Close {
  steps: Array<{ key: string; state: string; count: number; items: Array<{ code: string; text: string; value: string }> }>
  earlierEmpty: number
  status: string
  version: number
}
interface Group {
  key: string
  difference: string
  rows: Array<{ name: string; ledger: string; source: string; difference: string; entries: Array<{ id: string }> }>
}
interface Filing extends Doc {
  state: string
  dueDate: string
  amount: string
  suggestion: { amount: string; parts: Array<{ key: string; amount: string }> } | null
}

describe('Genel muhasebe · ay kapanışı ve vergi takvimi', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let userId: string
  let partnerId: string
  let vat20: string
  let periods: Array<{ id: string; version: number; status: string; startDate: string }>

  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`${name}.v1`, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const drain = async () => {
    for (let i = 0; i < 3; i++) await harness.drainOutbox()
  }
  const invoice = (date: string, unitPrice: string) => cmd('finance.create-invoice', { partnerId, invoiceDate: date, lines: [{ description: 'Hizmet', qty: '1', unitPrice, taxIds: [vat20] }] })
  const close = (month: number) => q<Close>('accounting.get-period-close', { id: periods[month - 1]!.id })
  const step = (c: Close, key: string) => c.steps.find((s) => s.key === key)
  const filing = (id: string) => q<Filing>('accounting.get-tax-filing', { id })
  const refresh = async () => {
    periods = (await q<Array<{ year: number; periods: typeof periods }>>('accounting.list-fiscal-years')).find((y) => y.year === YEAR)!.periods
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance', 'accounting'] })
    ;({ companyId, userId } = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } }))
    partnerId = await withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner', { kind: 'company', name: 'Cari', countryCode: 'DE', foreignTaxId: 'DE300000001', roles: ['customer', 'supplier'] })).id)
    vat20 = (await q<Array<{ id: string; name: string }>>('base.list-taxes')).find((t) => t.name === 'KDV %20')!.id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('eski programın mizanı denetlenir, taslak açılış fişi olur; ikinci açılış alınmaz', async () => {
    await cmd('accounting.open-fiscal-year', { year: YEAR, costSet: '7A' })
    await refresh()
    const date = `${YEAR}-01-01`
    const head = 'Hesap Kodu\tHesap Adı\tBorç Bakiye\tAlacak Bakiye'
    const bad = await web.post('/accounting/opening-balances', { intent: 'preview', date, content: `${head}\n120.01\tBilinmeyen Ltd.\t500,00\t\n500\tSermaye\t\t500,00` })
    expect(bad.text).toContain('bu adla cari yok')
    expect(bad.text).not.toContain('value="import"')
    await expect(cmd('accounting.import-opening-balances', { date, content: `${head}\n120.01\tBilinmeyen Ltd.\t500,00\t` })).rejects.toThrow()

    const content = `${head}\n100\tKASA\t1.000,00\t\n100.01\tMerkez\t750,00\t\n100.02\tŞube\t250,00\t\n180.01\tSigorta\t1.200,00\t\n500\tSermaye\t\t2.200,00`
    expect((await web.post('/accounting/opening-balances', { intent: 'preview', date, content })).text).toContain('value="import"')
    const done = await web.post('/accounting/opening-balances', { intent: 'import', date, content })
    expect(done.status).toBe(303)
    const id = /entries\/([^?]+)/.exec(done.headers.get('location')!)![1]!
    const entry = await q<Doc & { type: string; status: string; lines: Array<{ accountCode: string; debit: string; credit: string }> }>('accounting.get-journal-entry', { id })
    expect(entry).toMatchObject({ type: 'opening', status: 'draft' })
    expect(entry.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([['100', '1000.00', '0.00'], ['180', '1200.00', '0.00'], ['500', '0.00', '2200.00']])
    await expect(cmd('accounting.import-opening-balances', { date, content })).rejects.toThrow('taslak açılış fişi var')
    await cmd('accounting.post-journal-entry', { id, version: entry.version })
    await expect(cmd('accounting.import-opening-balances', { date, content })).rejects.toThrow('kesinleşmiş')
  })

  it('mutabakat: belge tutar, elle fişin farkı ve fişi gösterilir', async () => {
    const d = await invoice(`${YEAR}-02-10`, '1000')
    await cmd('finance.post-invoice', { id: d.id, version: d.version })
    await drain()
    const at = async () => (await q<{ groups: Group[] }>('accounting.get-reconciliation', { date: `${YEAR}-02-28` })).groups
    expect((await at()).find((g) => g.key === 'partners')).toMatchObject({ difference: '0.00', rows: [] })

    const draft = await cmd('accounting.create-journal-entry', { type: 'general', date: `${YEAR}-02-15`, description: 'Elle düzeltme', lines: [{ accountCode: '120', partnerId, debit: '50' }, { accountCode: '679', credit: '50' }] })
    await cmd('accounting.post-journal-entry', draft)
    const [row] = (await at()).find((g) => g.key === 'partners')!.rows
    expect(row).toMatchObject({ name: 'Cari', ledger: '1250.00', source: '1200.00', difference: '50.00', entries: [{ id: draft.id }] })
    // Kasa açılışı finansa girilmedi
    expect((await at()).find((g) => g.key === 'money')).toMatchObject({ difference: '1000.00' })
    const page = await web.get(`/accounting/reconciliation?date=${YEAR}-02-28`)
    expect(page.text).toContain(`/accounting/entries/${draft.id}`)
    expect(page.text).toContain('50,00 B')
  })

  it('ay kapanışı eksikleri bulur, iş bitince düşer; kilit boş önceki ayları da alır', async () => {
    const d = await invoice(`${YEAR}-03-05`, '300')
    await cmd('accounting.create-recurring-entry', { name: 'Sigorta', kind: 'expense', accountFrom: '180', accountTo: '770', total: '1200', startMonth: `${YEAR}-03`, months: 12 })
    let march = await close(3)
    expect(step(march, 'documents')).toMatchObject({ state: 'todo', items: [{ code: 'invoice', value: '1' }] })
    expect(step(march, 'recurring')).toMatchObject({ state: 'todo', count: 1 })
    expect(step(march, 'vat_return')).toMatchObject({ state: 'todo' })
    expect(step(march, 'payroll')).toBeUndefined()
    const url = `/accounting/periods/${periods[2]!.id}`
    const page = await web.get(url)
    expect(page.text).toContain('Taslakta kalan belgeleri kesinleştirin')
    expect(page.text).toContain('1 satış faturası')

    await cmd('finance.post-invoice', { id: d.id, version: d.version })
    await drain()
    await cmd('accounting.run-recurring-entries', { until: `${YEAR}-03` })
    await cmd('accounting.finalize-vat-return', { periodId: periods[2]!.id, version: 0 })
    await cmd('accounting.create-vat-offset', { periodId: periods[2]!.id })
    march = await close(3)
    for (const key of ['documents', 'recurring', 'events', 'drafts', 'vat_return', 'vat_offset']) expect(step(march, key)?.state, key).toBe('done')

    // Mayısta fiş yok; haziran kilidi nisan ve mayısı da kilitler, ocak-mart fişli olduğundan açık kalır.
    const june = await close(6)
    expect(june.earlierEmpty).toBe(2)
    expect((await web.post(`/accounting/periods/${periods[5]!.id}/lock`, { version: String(june.version), mode: 'full', from: 'close' })).headers.get('location')).toContain(periods[5]!.id)
    await refresh()
    expect(periods.slice(0, 7).map((p) => p.status)).toEqual(['open', 'open', 'open', 'locked', 'locked', 'locked', 'open'])
    const wrong = await web.post(`/accounting/periods/${periods[5]!.id}/reopen`, { version: String(periods[5]!.version), reason: '', from: 'close' })
    expect(wrong.status).toBe(422)
    expect(wrong.text).toContain('Ay kapanışı')
  })

  it('vergi takvimi başlatılınca beklenenler gelir; tutar önerilir, verildi kaydı ve geri alma çalışır', async () => {
    expect(await q('accounting.get-tax-calendar')).toMatchObject({ started: false, rows: [] })
    expect((await web.get('/accounting/tax-calendar')).text).toContain('Vergi takvimi başlatılmadı')
    const saved = await web.post('/accounting/settings', { version: '0', vatPayableAccountCode: '360', vatCarriedAccountCode: '190', taxpayerType: 'corporate', withholdingFrequency: 'monthly', eLedger: 'none', taxTrackingStart: `${YEAR}-02`, taxNoticeDays: '3', responsibleUserId: userId })
    expect(saved.status).toBe(303)

    const february = await filing(`vat1-${YEAR}-02`)
    expect(february).toMatchObject({ state: 'late', suggestion: { amount: '200.00' } })
    expect(await filing(`vat2-${YEAR}-02`)).toMatchObject({ state: 'none' })
    await expect(filing(`vat1-${YEAR}-01`)).rejects.toThrow('vergi takviminde yok')

    const url = `/accounting/tax-calendar/vat1-${YEAR}-02`
    expect((await web.post(`${url}/file`, { version: '0', filedOn: `${YEAR}-02-20`, amount: '200,00' })).status).toBe(422)
    expect((await web.post(`${url}/file`, { version: '0', filedOn: `${YEAR}-03-20`, amount: '200,00', reference: 'T-1' })).status).toBe(303)
    expect(await filing(`vat1-${YEAR}-02`)).toMatchObject({ state: 'filed', amount: '200.00', version: 1 })
    const page = await web.get(url)
    expect(page.text).toContain('T-1')
    expect(page.text).toContain('/finance/planned-payments/new?')
    expect((await web.post(`${url}/reopen`, { version: '1' })).status).toBe(303)
    expect(await filing(`vat1-${YEAR}-02`)).toMatchObject({ state: 'late', version: 2 })
  })

  it('geçici vergi kümülatif hesaplanır, önceki dönemin beyanı düşülür; uzatılan gün geçerli olur', async () => {
    // Yıl başından kâr: 1.000 + 300 satış, 50 diğer gelir, 100 sigorta gideri
    const first = await filing(`provisional-${YEAR}-Q1`)
    expect(first.suggestion).toMatchObject({ amount: '312.50' })
    await cmd('accounting.save-tax-filing', { id: first.id, version: 0, additions: '100', credits: '37,50' })
    expect((await filing(first.id)).suggestion!.amount).toBe('300.00')
    await cmd('accounting.file-tax-return', { id: first.id, version: 1, filedOn: `${YEAR}-05-10`, amount: '300' })
    expect((await filing(`provisional-${YEAR}-Q2`)).suggestion!.amount).toBe('12.50')
    await expect(cmd('accounting.save-tax-filing', { id: first.id, version: 2, additions: '5' })).rejects.toThrow('geri alın')

    await expect(cmd('accounting.save-tax-filing', { id: `annual-${YEAR}`, version: 0, dueDate: `${YEAR + 1}-04-01` })).rejects.toThrow()
    await cmd('accounting.save-tax-filing', { id: `annual-${YEAR}`, version: 0, dueDate: `${YEAR + 1}-05-12` })
    expect(await filing(`annual-${YEAR}`)).toMatchObject({ dueDate: `${YEAR + 1}-05-12` })
  })

  it('sabah hatırlatmasında fişi oluşmayan işlem sorumluya gider', async () => {
    // Mali yılı açılmamış yılın faturası fişe dönüşmez
    const d = await invoice(`${YEAR - 1}-12-15`, '10')
    await cmd('finance.post-invoice', { id: d.id, version: d.version })
    await drain()
    expect(await cmd<{ sent: number }>('accounting.send-reminders', {})).toMatchObject({ sent: expect.any(Number) })
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      const titles = db.prepare("SELECT title FROM core_notifications WHERE kind = 'accounting.posting-failed' AND user_id = ?").all(userId)
      expect(titles).toEqual([{ title: '1 işlemin muhasebe fişi oluşmadı' }])
    } finally {
      db.close()
    }
    const workspace = await web.get('/accounting/workspace')
    expect(workspace.text).toContain('1 işlemin fişi oluşmadı')
    expect(workspace.text).toContain('/accounting/periods/')
  })

  it('fiş kopyalanır: satırlar gelir, tarih bugün olur; kaynak belgeye bağlantı vardır', async () => {
    const entries = await q<Array<{ id: string; description: string; source: { type: string; id: string } | null }>>('accounting.list-journal-entries')
    const manual = entries.find((e) => e.description === 'Elle düzeltme')!
    const copy = await web.get(`/accounting/entries/new?copy=${manual.id}`)
    expect(copy.text).toContain('satırları kopyalandı')
    expect(copy.text).toContain('value="679"')
    expect(copy.text).toContain(`value="${TODAY}"`)
    const posted = entries.find((e) => e.source?.type === 'invoice')!
    expect((await web.get(`/accounting/entries/${posted.id}`)).text).toContain(`/finance/invoices/${posted.source!.id}`)
  })
})
