/** Banka ekstresi ve eşleştirme (Modül Kitapçığı finance, iş kuralı 12, kabul 9). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const OWN = 'TR330006100519786457841326'
const PARTNER_IBAN = 'TR320010009999901234567890'

interface Line {
  id: string
  version: number
  amount: string
  description: string
  counterpartyIban: string
  status: string
  suggestion: { target: Record<string, string>; by: string; label: string } | null
  matched: { docType: string; docId: string; docNo: string } | null
}
interface Statement {
  id: string
  version: number
  status: string
  openCount: number
  bookBalance: string | null
  closingBalance: string | null
  lines: Line[]
}
interface Doc {
  id: string
  number: string
  version: number
}

describe('Finans · banka ekstresi', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let bank: string
  let vat20: string
  let first: string
  let second: string

  const run = <T = Doc>(name: string, input: unknown, as?: string) => harness.dispatch<T>(`finance.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`finance.${name}.v1`, input, companyId)
  const load = (content: string, bankAccountId = bank) => run<{ id: string; added: number; skipped: number; suggested: number }>('import-bank-statement', { bankAccountId, fileName: 'ekstre.csv', content })
  const statement = (id: string) => q<Statement>('get-bank-statement', { id })
  const csv = (...rows: string[]) => ['Tarih;Açıklama;Tutar;Karşı IBAN;Dekont No', ...rows].join('\n')
  const balance = async (partnerId: string) => (await q<{ balance: string }>('get-partner-balance', { partnerId })).balance
  const customer = async (name: string, foreignTaxId: string) =>
    withInvoiceAddress(harness, companyId, (await harness.dispatch<Doc>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'DE', foreignTaxId, roles: ['customer'] }, companyId)).id)
  const invoice = async (partnerId: string, net: string) => {
    const d = await run('create-invoice', { partnerId, invoiceDate: '2026-12-01', dueDate: '2026-12-05', lines: [{ description: 'Hizmet', qty: '1', unitPrice: net, taxIds: [vat20] }] })
    return run('post-invoice', { id: d.id, version: d.version })
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', ...ADMIN } })).companyId
    vat20 = (await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>('base.list-taxes.v1', {}, companyId)).find(
      (t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator
    )!.id
    first = await customer('Nordwind GmbH', 'DE100000001')
    second = await customer('Südwind GmbH', 'DE100000002')
    await harness.dispatch('contacts.save-partner-bank-account.v1', { partnerId: second, iban: PARTNER_IBAN, currencyCode: 'TRY' }, companyId)
    bank = (await run('create-bank-account', { code: 'BNK-1', name: 'Ana hesap', iban: OWN })).id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
  }, 120_000)
  afterAll(() => harness?.close())

  it('referansı fatura numarası olan satır önerilir; onaydan önce cari harekete yazılmaz (kabul 9)', async () => {
    const inv = await invoice(first, '1000')
    const r = await load(csv(`10.12.2026;${inv.number} ödemesi;1.200,00;;D1`, '11.12.2026;Hesap işletim ücreti;-15,00;;D2', `12.12.2026;Havale;500,00;${PARTNER_IBAN};D3`))
    expect(r).toMatchObject({ added: 3, skipped: 0, suggested: 2 })
    const s = await statement(r.id)
    expect(s.status).toBe('imported')
    expect(s.lines.map((l) => [l.status, l.suggestion?.by])).toEqual([['suggested', 'reference'], ['unmatched', undefined], ['suggested', 'iban']])
    expect(s.lines[0]!.suggestion!.label).toContain(inv.number)
    expect(s.lines[2]!.counterpartyIban).toMatch(/^\*+7890$/)
    expect(await balance(first)).toBe('1200.00')

    const [paid, fee, transfer] = s.lines as [Line, Line, Line]
    const done = await run<Line>('match-bank-line', { id: paid.id, version: paid.version, target: paid.suggestion!.target })
    expect(done).toMatchObject({ status: 'matched', matched: { docType: 'payment', docNo: expect.stringMatching(/^TH-2026-/) } })
    expect(await balance(first)).toBe('0.00')
    expect(await q('get-invoice', { id: inv.id })).toMatchObject({ residual: '0.00' })
    await expect(run('match-bank-line', { id: paid.id, version: done.version, target: { kind: 'ignore' } })).rejects.toThrow(/zaten/)
    await run('match-bank-line', { id: fee.id, version: fee.version, target: { kind: 'entry' } })
    await run('match-bank-line', { id: transfer.id, version: transfer.version, target: transfer.suggestion!.target })
    expect(await statement(r.id)).toMatchObject({ status: 'done', openCount: 0, bookBalance: '1685.00' })
    expect(await balance(second)).toBe('-500.00')
  })

  it('aynı hareket ikinci dosyada atlanır; aynı günkü iki eş hareket korunur; hepsi eskiyse dosya reddedilir', async () => {
    const twin = '13.12.2026;POS;10,00;;P'
    expect(await load(csv(twin, twin))).toMatchObject({ added: 2 })
    await expect(load(csv(twin, twin))).rejects.toThrow(/daha önce yüklenmiş/)
    expect(await load(csv(twin, twin, '14.12.2026;POS;20,00;;P'))).toMatchObject({ added: 1, skipped: 2 })
  })

  it('başka hesabın ya da ileri tarihli ekstre reddedilir', async () => {
    await expect(load(`Hesap;${PARTNER_IBAN}\n${csv('10.12.2026;x;1,00;;')}`)).rejects.toThrow()
    await expect(load(csv('10.12.2099;x;1,00;;'))).rejects.toThrow(/ileri tarihli/)
  })

  it('elle girilmiş tahsilat ikinci kez açılmaz; tahsilat iptal edilince satır yeniden bekler', async () => {
    const p = await run('register-payment', { direction: 'in', partnerId: second, bankAccountId: bank, date: '2026-12-15', amount: '333' })
    const r = await load(csv(`16.12.2026;Havale;333,00;${PARTNER_IBAN};E1`))
    const [line] = (await statement(r.id)).lines as [Line]
    expect(line.suggestion).toMatchObject({ target: { kind: 'move' }, by: 'iban' })
    const matched = await run<Line>('match-bank-line', { id: line.id, version: line.version, target: line.suggestion!.target })
    expect(matched.matched).toMatchObject({ docId: p.id, docNo: p.number })
    await run('cancel-payment', { id: p.id, version: p.version, reason: 'yanlış' })
    expect(await statement(r.id)).toMatchObject({ status: 'imported', lines: [{ status: 'unmatched', matched: null }] })
  })

  it('kural öneri üretir; eşleşme geri alınır, belgesi kalır; eşleşmiş satırı olan ekstre silinmez', async () => {
    await run('create-bank-rule', { field: 'description', pattern: 'MASRAF', direction: 'out', action: 'entry', purpose: 'bank_fee' })
    await expect(run('create-bank-rule', { field: 'description', pattern: 'kira', action: 'partner' })).rejects.toThrow()
    const r = await load(csv('17.12.2026;Havale masrafı;-7,50;;M1'))
    const [line] = (await statement(r.id)).lines as [Line]
    expect(line.suggestion).toMatchObject({ target: { kind: 'entry', purpose: 'bank_fee' }, by: 'rule' })
    const done = await run<Line>('match-bank-line', { id: line.id, version: line.version, target: { kind: 'entry', purpose: 'bank_fee' } })
    await expect(run('delete-bank-statement', { id: r.id, version: 1 })).rejects.toThrow(/silinemez/)
    const open = await run<Line>('unmatch-bank-line', { id: line.id, version: done.version })
    expect(open.status).toBe('unmatched')
    expect(await q('get-cash-entry', { id: done.matched!.docId })).toMatchObject({ status: 'posted', purpose: 'bank_fee' })
    await run('refresh-bank-suggestions', { id: r.id })
    expect((await statement(r.id)).lines[0]!.suggestion).toMatchObject({ target: { kind: 'move' } })
    await run('delete-bank-statement', { id: r.id, version: 1 })
  })

  it('kendi hesabına giden para virmandır; diğer hesabın ekstresi aynı virmanla eşleşir', async () => {
    const other = (await run('create-bank-account', { code: 'BNK-2', name: 'Yedek hesap', iban: 'TR470006200000100001234567' }).catch(() => run('create-bank-account', { code: 'BNK-2', name: 'Yedek hesap' }))).id
    const a = await load(csv('18.12.2026;Hesaplar arası;-100,00;;V1'))
    const [line] = (await statement(a.id)).lines as [Line]
    const done = await run<Line>('match-bank-line', { id: line.id, version: line.version, target: { kind: 'transfer', accountId: other } })
    const b = await load(csv('18.12.2026;Hesaplar arası;100,00;;V2'), other)
    const [twin] = (await statement(b.id)).lines as [Line]
    expect(twin.suggestion).toMatchObject({ target: { kind: 'move' }, by: 'amount' })
    expect(await run('match-bank-line', { id: twin.id, version: twin.version, target: twin.suggestion!.target })).toMatchObject({ matched: { docNo: done.matched!.docNo } })
  })

  it('ekranlar: yükleme, toplu onay, elle eşleştirme ve kurallar', async () => {
    await web.get('/finance/bank-statements')
    const sent = await web.upload('/finance/bank-statements', { bankAccountId: bank }, { field: 'file', name: 'aralik.csv', content: csv(`19.12.2026;Havale;45,00;${PARTNER_IBAN};W1`, '19.12.2026;Bilinmeyen;46,00;;W2') })
    expect(sent.status).toBe(303)
    const url = sent.headers.get('location')!
    const id = /bank-statements\/([^?]+)/.exec(url)![1]!
    const page = await web.get(`/finance/bank-statements/${id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Yeni tahsilat: Südwind GmbH')
    const [known, unknown] = (await statement(id)).lines as [Line, Line]
    const confirmed = await web.post(`/finance/bank-statements/${id}/confirm`, { [`pick_${known.id}`]: String(known.version) })
    expect(confirmed.status).toBe(303)
    expect((await web.get(`/finance/bank-lines/${unknown.id}`)).text).toContain('Hareketi eşleştir')
    const bad = await web.post(`/finance/bank-lines/${unknown.id}`, { version: String(unknown.version), kind: 'payment', partnerId: '' })
    expect(bad.status).toBe(422)
    const ok = await web.post(`/finance/bank-lines/${unknown.id}`, { version: String(unknown.version), kind: 'ignore' })
    expect(ok.status).toBe(303)
    expect(await statement(id)).toMatchObject({ status: 'done' })
    expect((await web.get('/finance/bank-rules')).text).toContain('MASRAF')
    expect((await web.get('/finance/workspace')).text).toContain('Eşleşmeyen banka satırı')
  })
})
