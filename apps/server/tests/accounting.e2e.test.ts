/**
 * accounting modülü, birinci dilim (Modül Kitapçığı accounting): mali yıl ve hesap planı, elle fiş ve
 * denge (kabul 1), ters kayıt, dönem kilidi ve finansın dönem kontrolü (kabul 5), izinler ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Account {
  id: string
  code: string
  isPostable: boolean
  version: number
}
interface Entry {
  id: string
  number: string
  status: string
  date: string
  version: number
  isBalanced: boolean
  reversalOf: { id: string; number: string } | null
  reversedBy: { id: string; number: string } | null
  lines: Array<{
    accountCode: string
    debit: string
    credit: string
    currencyCode: string
    amountCurrency: string
    rate: string
    partnerName: string
  }>
}
interface Period {
  id: string
  name: string
  status: string
  version: number
  entryCount: number
}
interface Year {
  id: string
  year: number
  version: number
  costSet: string
  periods: Period[]
}
interface Doc {
  id: string
  version: number
  status: string
}

describe('Genel muhasebe · hesap planı, dönem ve yevmiye fişi', () => {
  let harness: HttpHarness
  let companyId: string
  let customer: string
  let bank: string
  let accountant: string
  let manager: string
  let web: CookieClient

  const run = <T>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(`accounting.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) =>
    harness.query<T>(`accounting.${name}.v1`, input, companyId, as)
  const fin = <T>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(`finance.${name}.v1`, input, companyId, as)
  const accounts = async () => new Map((await q<Account[]>('list-accounts', {})).map((a) => [a.code, a]))
  const period = async (name: string) =>
    (await q<Year[]>('list-fiscal-years', {})).flatMap((y) => y.periods).find((p) => p.name === name)!
  const lock = async (name: string, mode: string, as?: string) => {
    const p = await period(name)
    return run('lock-period', { id: p.id, version: p.version, mode, modules: ['finance'] }, as)
  }
  const reopen = async (name: string) => {
    const p = await period(name)
    return run('reopen-period', { id: p.id, version: p.version, reason: 'Düzeltme' })
  }
  const draft = (lines: unknown[], over: Record<string, unknown> = {}, as?: string) =>
    run<Entry>('create-journal-entry', { type: 'general', date: '2026-12-10', lines, ...over }, as)
  const post = (e: { id: string; version: number }, as?: string) =>
    run<Entry>('post-journal-entry', { id: e.id, version: e.version }, as)
  const capital = (amount = '1000') => [
    { accountCode: '102', debit: amount },
    { accountCode: '500', credit: amount },
  ]
  const receipt = async (date: string) =>
    fin<Doc>('create-payment', { direction: 'in', partnerId: customer, date, bankAccountId: bank, amount: '100' })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance', 'accounting'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    customer = await withInvoiceAddress(
      harness,
      companyId,
      (
        await harness.dispatch<{ id: string }>(
          'contacts.create-partner.v1',
          { kind: 'company', name: 'Nordwind GmbH', countryCode: 'DE', foreignTaxId: 'DE100000001', roles: ['customer'] },
          companyId
        )
      ).id
    )
    bank = (await fin<{ id: string }>('create-bank-account', { code: 'BNK-1', name: 'Vadesiz TL' })).id
    const user = async (name: string, permissions: string[]) => {
      const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name, permissions }, companyId)
      const u = await harness.dispatch<{ id: string }>(
        'base.create-user.v1',
        { name, email: `${name.toLowerCase()}@acme.test`, password: 'Muhasebe-Parola-1' },
        companyId
      )
      await harness.dispatch('base.set-user-roles.v1', { userId: u.id, roleIds: [role.id] }, companyId)
      return u.id
    }
    const entry = ['accounting.workspace.read', 'accounting.entry.read', 'accounting.entry.create', 'accounting.entry.post']
    accountant = await user('Muhasebeci', entry)
    manager = await user('Mudur', [...entry, 'accounting.period.lock'])
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
  })
  afterAll(() => harness?.close())

  it('mali yıl açılmadan fiş girilemez, finans kaydı engellenmez; ilk mali yıl hesap planını yükler', async () => {
    await expect(draft(capital())).rejects.toThrow()
    const early = await receipt('2026-12-01')
    expect((await fin<Doc>('post-payment', { id: early.id, version: early.version })).status).toBe('posted')
    expect((await accounts()).size).toBe(0)
    expect((await web.get('/accounting/workspace')).text).toContain('Muhasebe henüz başlatılmadı')

    const year = await run<Year>('open-fiscal-year', { year: 2026, costSet: '7A' })
    expect(year.periods).toHaveLength(12)
    const chart = await accounts()
    expect([...chart.values()].filter((a) => a.code.length === 3)).toHaveLength(271)
    await expect(run('open-fiscal-year', { year: 2026, costSet: '7A' })).rejects.toThrow()
    await expect(run('open-fiscal-year', { year: 2028, costSet: '7A' })).rejects.toThrow()
  })

  it('maliyet hesapları seçeneği fiş yokken değişir; yılda fiş varken değişmez (iş kuralı 11)', async () => {
    const [y] = await q<Year[]>('list-fiscal-years', {})
    const b = await run<Year>('change-cost-set', { id: y!.id, version: y!.version, costSet: '7B' })
    await expect(draft([{ accountCode: '770', debit: '10' }, { accountCode: '102', credit: '10' }])).rejects.toThrow()
    const a = await run<Year>('change-cost-set', { id: b.id, version: b.version, costSet: '7A' })
    const e = await draft([{ accountCode: '770', debit: '10' }, { accountCode: '102', credit: '10' }])
    await expect(run('change-cost-set', { id: a.id, version: a.version, costSet: '7B' })).rejects.toThrow(/fiş var/)
    await run('delete-journal-entry', { id: e.id })
  })

  it('dengesiz fiş taslak kalır, kesinleşmez ve satırda hata gösterilir (kabul 1)', async () => {
    const e = await draft([
      { accountCode: '102', debit: '100' },
      { accountCode: '500', credit: '99,99' },
    ])
    expect(e).toMatchObject({ status: 'draft', number: '', isBalanced: false })
    await expect(post(e)).rejects.toThrow()
    await web.get(`/accounting/entries/${e.id}`)
    const page = await web.post(`/accounting/entries/${e.id}`, {
      version: String(e.version),
      type: 'general',
      date: '2026-12-10',
      intent: 'post',
      'lines[0][accountCode]': '102',
      'lines[0][debit]': '100',
      'lines[3][accountCode]': '500',
      'lines[3][credit]': '99,99',
    })
    expect(page.status).toBe(422)
    expect(page.text).toContain('alacak tarafı 0,01 eksik')
    expect(page.text).toContain('kesinleşmedi')
    const saved = await q<Entry>('get-journal-entry', { id: e.id })
    expect(saved.status).toBe('draft')
    await run('delete-journal-entry', { id: e.id })
  })

  it('dengeli fiş numara alır, değiştirilemez ve silinemez; ters fişle kapanır', async () => {
    const e = await post(await draft(capital()))
    expect(e).toMatchObject({ status: 'posted', number: 'YF-2026-000001' })
    const ref = { id: e.id, version: e.version }
    await expect(run('update-journal-entry', { ...ref, type: 'general', lines: capital('5') })).rejects.toThrow(
      /değiştirilemez/
    )
    await expect(run('delete-journal-entry', { id: e.id })).rejects.toThrow(/silinemez/)
    await expect(run('reverse-journal-entry', { ...ref, reason: 'Hata', date: '2026-12-09' })).rejects.toThrow()
    const reversal = await run<Entry>('reverse-journal-entry', { ...ref, reason: 'Hata', date: '2026-12-11' })
    expect(reversal).toMatchObject({ status: 'posted', number: 'YF-2026-000002', reversalOf: { number: e.number } })
    expect(reversal.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['102', '0.00', '1000.00'],
      ['500', '1000.00', '0.00'],
    ])
    const original = await q<Entry>('get-journal-entry', { id: e.id })
    expect(original).toMatchObject({ status: 'reversed', reversedBy: { number: reversal.number } })
    await expect(run('reverse-journal-entry', { id: e.id, version: original.version, reason: 'x' })).rejects.toThrow(
      /zaten/
    )
    await expect(
      run('reverse-journal-entry', { id: reversal.id, version: reversal.version, reason: 'x' })
    ).rejects.toThrow(/yeniden ters/)
    expect((await web.get('/accounting/reversals')).text).toContain(reversal.number)
  })

  it('satır kuralları: cari zorunlu, grup ve bilinmeyen hesap reddedilir, borç ve alacak birlikte olamaz', async () => {
    const other = { accountCode: '600', credit: '100' }
    for (const line of [
      { accountCode: '120', debit: '100' },
      { accountCode: '12', debit: '100' },
      { accountCode: '999', debit: '100' },
      { accountCode: '790', debit: '100' },
      { accountCode: '102', debit: '100', credit: '100' },
      { accountCode: '102' },
    ])
      await expect(draft([line, other]), JSON.stringify(line)).rejects.toThrow()
    const e = await draft([{ accountCode: '120', debit: '100', partnerId: customer }, other])
    expect(e.lines[0]!.partnerName).toBe('Nordwind GmbH')
    await expect(harness.dispatch('contacts.delete-partner.v1', { id: customer }, companyId)).rejects.toThrow()
    await run('delete-journal-entry', { id: e.id })
  })

  it('dövizli satır yerel paraya çevrilir; dövizli hesap yalnızca kendi para birimini alır', async () => {
    await run('create-account', { code: '102.02', name: 'Vadesiz USD', currencyCode: 'USD' }).then(
      () => Promise.reject(new Error('kayıtlı hesaba alt hesap açıldı')),
      (e: Error) => expect(e.message).toMatch(/fiş satırı var/)
    )
    const usd = await run<Account>('create-account', { code: '108.01', name: 'Yoldaki USD', currencyCode: 'USD' })
    expect((await accounts()).get('108')!.isPostable).toBe(false)
    const e = await draft([
      { accountCode: '108.01', debit: '100', rate: '40,123456' },
      { accountCode: '500', credit: '4012,35' },
    ])
    expect(e.isBalanced).toBe(true)
    expect(e.lines[0]).toMatchObject({ debit: '4012.35', currencyCode: 'USD', amountCurrency: '100.00', rate: '40.123456' })
    const wrong = [{ accountCode: '108.01', debit: '1', currencyCode: 'EUR', rate: '1' }, { accountCode: '500', credit: '1' }]
    await expect(draft(wrong)).rejects.toThrow()
    await expect(run('delete-account', { id: usd.id })).rejects.toThrow(/kullanılan/)
    await run('delete-journal-entry', { id: e.id })
    await run('delete-account', { id: usd.id })
    const chart = await accounts()
    expect(chart.get('108')!.isPostable).toBe(true)
    await expect(run('delete-account', { id: chart.get('108')!.id })).rejects.toThrow(/silinemez/)
  })

  it('kilitli döneme tarihli finans belgesi kesinleştirilemez ve iptal edilemez; açılınca kesinleşir (kabul 5)', async () => {
    const taxes = await harness.query<Array<{ id: string; type: string; isActive: boolean }>>(
      'base.list-taxes.v1',
      {},
      companyId
    )
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive)!.id
    const newInvoice = () =>
      fin<Doc>('create-invoice', {
        partnerId: customer,
        invoiceDate: '2026-03-15',
        dueDate: '2026-03-15',
        lines: [{ description: 'Hizmet', qty: '1', unitPrice: '100', taxIds: [vat] }],
      })
    const posted = await newInvoice()
    const done = await fin<Doc>('post-invoice', { id: posted.id, version: posted.version })
    const waiting = await newInvoice()
    const payment = await receipt('2026-03-20')

    await lock('Mart 2026', 'full')
    await expect(fin('post-invoice', { id: waiting.id, version: waiting.version })).rejects.toThrow(/Mart 2026.*kilitli/)
    await expect(fin('post-payment', { id: payment.id, version: payment.version })).rejects.toThrow(/Mart 2026.*kilitli/)
    await expect(fin('cancel-invoice', { id: done.id, version: done.version, reason: 'x' })).rejects.toThrow(/kilitli/)
    await expect(draft(capital(), { date: '2026-03-15' })).rejects.toThrow()
    await expect(lock('Mart 2026', 'full')).rejects.toThrow(/zaten kilitli/)

    await reopen('Mart 2026')
    expect((await fin<Doc>('post-invoice', { id: waiting.id, version: waiting.version })).status).toBe('posted')
  })

  it('yalnızca finansa kapatılan dönemde fiş girilir; taslağı olan dönem tam kilitlenmez', async () => {
    await lock('Nisan 2026', 'modules')
    const p = await receipt('2026-04-02')
    await expect(fin('post-payment', { id: p.id, version: p.version })).rejects.toThrow(/Nisan 2026/)
    const e = await draft(capital(), { date: '2026-04-02' })
    await expect(lock('Nisan 2026', 'full')).rejects.toThrow(/1 taslak fiş/)
    await post(e)
    await lock('Nisan 2026', 'full')
    expect((await period('Nisan 2026')).status).toBe('locked')
  })

  it('yumuşak kilitli döneme yalnızca muhasebe yöneticisi kayıt yapar', async () => {
    const own = await draft(capital(), { date: '2026-05-05' }, accountant)
    await lock('Mayıs 2026', 'soft', manager)
    await expect(post(own, accountant)).rejects.toThrow()
    expect((await post(own, manager)).status).toBe('posted')
    const check = { date: '2026-05-05', module: 'finance' }
    expect(await q('is-period-open', check, accountant)).toMatchObject({ open: false, status: 'soft_locked' })
    expect(await q('is-period-open', check, manager)).toMatchObject({ open: true })
  })

  it('izinler: muhasebeci dönem kilitleyemez, hesap açamaz ve ters kaydedemez', async () => {
    const e = await post(await draft(capital('7'), {}, accountant), accountant)
    await expect(lock('Haziran 2026', 'full', accountant)).rejects.toThrow()
    await expect(run('create-account', { code: '770.01', name: 'Kira' }, accountant)).rejects.toThrow()
    await expect(
      run('reverse-journal-entry', { id: e.id, version: e.version, reason: 'x' }, accountant)
    ).rejects.toThrow()
    const p = await period('Haziran 2026')
    await expect(
      run('reopen-period', { id: p.id, version: p.version, reason: 'x' }, manager)
    ).rejects.toThrow()
  })

  it('ekranlar: fiş girişi, kesinleştirme, dönem kilidi ve hesap kartı', async () => {
    await web.get('/accounting/entries/new')
    const partnerCode = (
      await harness.query<{ code: string }>('contacts.get-partner.v1', { id: customer }, companyId)
    ).code
    const bad = await web.post('/accounting/entries', {
      type: 'general',
      date: '2026-12-12',
      'lines[0][accountCode]': '120',
      'lines[0][partnerCode]': 'YOK-1',
      'lines[0][debit]': '50',
    })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('cari bulunamadı')
    const created = await web.post('/accounting/entries', {
      type: 'general',
      date: '2026-12-12',
      intent: 'post',
      'lines[0][accountCode]': '120',
      'lines[0][partnerCode]': partnerCode,
      'lines[0][debit]': '50',
      'lines[1][accountCode]': '600',
      'lines[1][credit]': '50',
    })
    expect(created.status).toBe(303)
    const show = await web.get(created.headers.get('location')!)
    expect(show.text).toContain('Fiş kesinleşti')
    expect(show.text).toContain('Ters kaydet')

    for (const path of ['/accounting/workspace', '/accounting/entries', '/accounting/accounts', '/accounting/periods'])
      expect((await web.get(path)).status, path).toBe(200)
    const p = await period('Temmuz 2026')
    const locked = await web.post(`/accounting/periods/${p.id}/lock`, { version: String(p.version), mode: 'full' })
    expect(locked.status).toBe(303)
    const again = await period('Temmuz 2026')
    expect(again.status).toBe('locked')
    const noReason = await web.post(`/accounting/periods/${p.id}/reopen`, { version: String(again.version) })
    expect(noReason.status).toBe(422)
    expect(noReason.text).toContain('gerekçesi zorunlu')

    await web.get('/accounting/accounts/new?parent=770')
    const account = await web.post('/accounting/accounts', { code: '770.01', name: 'Kira gideri', isActive: 'true' })
    expect(account.status).toBe(303)
    expect((await web.get(account.headers.get('location')!)).text).toContain('Kira gideri')
  })
})
