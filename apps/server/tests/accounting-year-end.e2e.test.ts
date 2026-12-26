/** accounting modülü: bilanço, gelir tablosu ve yıl sonu kapanışı (iş kuralı 9, kabul 7; ADR-0038). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Entry {
  id: string
  version: number
  number: string
  type: string
  status: string
  journalNo: number | null
  lines: Array<{ accountCode: string; debit: string; credit: string; partnerId: string | null; currencyCode: string; amountCurrency: string }>
}
interface Row {
  kind: string
  code: string
  label: string
  current: string
  previous: string | null
}
interface Sheet {
  isBalanced: boolean
  isClosed: boolean
  openingMissing: boolean
  previousDate: string | null
  assets: Row[]
  liabilities: Row[]
  reversed: Array<{ accountCode: string; partnerCount: number; amount: string }>
}
interface YearEnd {
  version: number
  status: string
  entries: Array<{ step: string; entry: { id: string; number: string } | null }>
  profitBeforeTax: string
  tax: string
  suggestedTax: string
  netProfit: string
  problems: string[]
  warnings: string[]
}
interface Year {
  id: string
  year: number
  status: string
  periods: Array<{ id: string; month: number; status: string; version: number }>
}

describe('Genel muhasebe · mali tablolar ve yıl sonu kapanışı', () => {
  let harness: HttpHarness
  let companyId: string
  let customer: string
  let accountant: string
  let web: CookieClient

  const run = <T>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(`accounting.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) =>
    harness.query<T>(`accounting.${name}.v1`, input, companyId, as)
  const year = async (n: number) => (await q<Year[]>('list-fiscal-years', {})).find((y) => y.year === n)!
  const draft = (date: string, lines: unknown[], type = 'general') =>
    run<Entry>('create-journal-entry', { type, date, lines })
  const post = async (e: Entry) => run<Entry>('post-journal-entry', { id: e.id, version: e.version })
  const book = async (date: string, debit: string, credit: string, amount: string, over = {}) =>
    post(await draft(date, [{ accountCode: debit, debit: amount, ...over }, { accountCode: credit, credit: amount, ...over }]))
  const preview = async (n: number, tax?: string) =>
    q<YearEnd>('get-year-end', { fiscalYearId: (await year(n)).id, ...(tax ? { tax } : {}) })
  const close = async (n: number, tax?: string) => {
    const p = await preview(n, tax)
    return run<YearEnd>('close-fiscal-year', {
      fiscalYearId: (await year(n)).id,
      version: p.version,
      profitBeforeTax: p.profitBeforeTax,
      tax: p.tax,
    })
  }
  const reopen = async (n: number, reason = 'Eksik fatura') =>
    run<YearEnd>('reopen-fiscal-year', { fiscalYearId: (await year(n)).id, reason })
  const sheet = (date: string, compare = 'year_end') => q<Sheet>('get-balance-sheet', { date, compare })
  const income = (from: string, to: string) => q<{ rows: Row[]; previousFrom: string | null }>('get-income-statement', { from, to })
  const account = (rows: Row[], code: string) => rows.find((r) => r.code === code)?.current
  const line = (rows: Row[], label: string) => rows.find((r) => r.label === label)!
  const balance = async (accountCode: string, n: number) =>
    (await q<{ balance: string }>('get-account-balance', { accountCode, from: `${n}-01-01`, to: `${n}-12-31` })).balance

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance', 'accounting'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    customer = (
      await harness.dispatch<{ id: string }>(
        'contacts.create-partner.v1',
        { kind: 'company', name: 'Nordwind GmbH', countryCode: 'DE', foreignTaxId: 'DE100000001', roles: ['customer'] },
        companyId
      )
    ).id
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Muhasebeci', permissions: ['accounting.workspace.read', 'accounting.entry.read'] },
      companyId
    )
    accountant = (
      await harness.dispatch<{ id: string }>(
        'base.create-user.v1',
        { name: 'Muhasebeci', email: 'muhasebeci@acme.test', password: 'Muhasebe-Parola-1' },
        companyId
      )
    ).id
    await harness.dispatch('base.set-user-roles.v1', { userId: accountant, roleIds: [role.id] }, companyId)
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)

    await run('open-fiscal-year', { year: 2024, costSet: '7A' })
    await book('2024-01-02', '102', '500', '1000')
    await book('2024-02-01', '153', '102', '150')
    await post(
      await draft('2024-03-01', [
        { accountCode: '120', debit: '20', currencyCode: 'USD', rate: '30', partnerId: customer },
        { accountCode: '600', credit: '600' },
      ])
    )
    await book('2024-03-01', '621', '153', '100')
    await book('2024-04-01', '770', '102', '200')
    await book('2024-05-01', '193', '102', '30')
  })
  afterAll(() => harness?.close())

  it('açık yılda bilanço dönem kârını hesaplar ve denktir; gelir tablosu 770’i 632’de gösterir', async () => {
    const s = await sheet('2024-12-31')
    expect(s).toMatchObject({ isBalanced: true, isClosed: false, previousDate: null })
    expect([account(s.assets, '120'), account(s.assets, '153'), account(s.liabilities, '590')]).toEqual(['600.00', '50.00', '300.00'])
    const { rows } = await income('2024-01-01', '2024-12-31')
    expect(line(rows, 'Dönem net kârı veya zararı').current).toBe('300.00')
    expect(account(rows, '632')).toBe('-200.00')
    expect(line((await income('2024-04-01', '2024-04-30')).rows, 'Dönem net kârı veya zararı').current).toBe('-200.00')
  })

  it('engeller: yeni yıl açılmamış, taslak fiş, kilitli Aralık', async () => {
    expect((await preview(2024)).problems.join()).toContain('2025 mali yılı açılmamış')
    await expect(close(2024)).rejects.toThrow('2025 mali yılı açılmamış')
    await run('open-fiscal-year', { year: 2025, costSet: '7A' })
    const d = await draft('2024-06-01', [{ accountCode: '102', debit: '1' }, { accountCode: '500', credit: '1' }])
    expect((await preview(2024)).problems).toEqual(['Yılda 1 taslak fiş var; kesinleştirin ya da silin.'])
    await run('delete-journal-entry', { id: d.id })
    const december = (await year(2024)).periods[11]!
    await run('lock-period', { id: december.id, version: december.version, mode: 'full' })
    expect((await preview(2024)).problems.join()).toContain('Aralık 2024 dönemi kilitli')
    await run('reopen-period', { id: december.id, version: december.version + 1, reason: 'Kapanış' })
    expect((await preview(2024)).problems).toEqual([])
    // 2023 açılmadığı için 2024 ilk yıldır; 2025 ise 2024 kapanmadan kapatılamaz.
    expect((await preview(2025)).problems.join()).toContain('2024 mali yılı kapatılmadı')
  })

  it('parametredeki oran karşılık önerir; defter değiştiyse kapatma durur', async () => {
    const { version } = await q<{ version: number }>('get-settings', {})
    await run('update-settings', { version, taxRate: '25' })
    const p = await preview(2024)
    expect(p).toMatchObject({ profitBeforeTax: '300.00', suggestedTax: '75.00', tax: '75.00', netProfit: '225.00' })
    const input = { fiscalYearId: (await year(2024)).id, version: p.version, tax: '75' }
    await expect(run('close-fiscal-year', { ...input, profitBeforeTax: '299.00' })).rejects.toThrow('kâr değişti')
  })

  it('kapanışta 6 ve 7 sıfırlanır, açılış yalnızca bilanço hesaplarını taşır (kabul 7)', async () => {
    expect((await sheet('2024-12-31')).assets.at(-1)!.current).toBe('1300.00')
    // Peşin ödenen 30, varlıktan (193) karşılığın düzenleyici hesabına (371) geçer.
    const before = '1270.00'
    const closed = await close(2024)
    expect(closed).toMatchObject({ status: 'closed', profitBeforeTax: '300.00', tax: '75.00', netProfit: '225.00', problems: [] })
    expect(closed.entries.map((e) => e.step)).toEqual(['cost', 'tax', 'result', 'closing', 'opening', 'transfer'])
    expect([await balance('6', 2024), await balance('7', 2024), await balance('1', 2024)]).toEqual(['0.00', '0.00', '0.00'])

    const opening = await q<Entry>('get-journal-entry', { id: closed.entries.find((e) => e.step === 'opening')!.entry!.id })
    expect(opening).toMatchObject({ type: 'opening', status: 'posted' })
    expect(opening.lines.every((l) => /^[1-5]/.test(l.accountCode))).toBe(true)
    expect(opening.lines.find((l) => l.accountCode === '120')).toMatchObject({
      debit: '600.00',
      partnerId: customer,
      currencyCode: 'USD',
      amountCurrency: '20.00',
    })
    expect([await balance('590', 2025), await balance('570', 2025), await balance('371', 2025)]).toEqual(['0.00', '-225.00', '30.00'])

    // Kapanmış yılın tabloları kapanış fişinden etkilenmez.
    const s = await sheet('2024-12-31')
    expect(s).toMatchObject({ isBalanced: true, isClosed: true })
    expect([s.assets.at(-1)!.current, account(s.liabilities, '590'), account(s.liabilities, '370')]).toEqual([before, '225.00', '75.00'])
    const { rows } = await income('2024-01-01', '2024-12-31')
    expect([line(rows, 'Dönem kârı veya zararı').current, line(rows, 'Dönem net kârı veya zararı').current]).toEqual(['300.00', '225.00'])
    const trial = (excludeClosing: boolean) =>
      q<{ isBalanced: boolean; totals: { balanceDebit: string } }>('get-trial-balance', { from: '2024-01-01', to: '2024-12-31', excludeClosing })
    expect((await trial(false)).totals.balanceDebit).toBe('0.00')
    expect(await trial(true)).toMatchObject({ isBalanced: true, totals: { balanceDebit: '1600.00' } })

    const next = await sheet('2025-01-31')
    expect(next).toMatchObject({ isBalanced: true, openingMissing: false, previousDate: '2024-12-31' })
    expect(next.assets.at(-1)!).toMatchObject({ current: before, previous: before })
  })

  it('kapalı yıl kilitlidir, madde numaraları kesindir; yıl sonu fişi elle ters kaydedilemez', async () => {
    const y = await year(2024)
    expect(y.status).toBe('closed')
    expect(y.periods.every((p) => p.status === 'locked')).toBe(true)
    await expect(draft('2024-12-31', [{ accountCode: '102', debit: '1' }, { accountCode: '500', credit: '1' }])).rejects.toThrow()
    const p = await preview(2024)
    const closing = await q<Entry>('get-journal-entry', { id: p.entries.find((e) => e.step === 'closing')!.entry!.id })
    expect(closing.journalNo).toBe(10)
    await expect(run('reverse-journal-entry', { id: closing.id, version: closing.version, reason: 'x' })).rejects.toThrow('Yıl sonu kapanışı')
    await expect(close(2024)).rejects.toThrow('zaten kapalı')
    const second = await draft('2025-01-01', [{ accountCode: '102', debit: '1' }, { accountCode: '500', credit: '1' }], 'opening')
    await expect(post(second)).rejects.toThrow('ikinci açılış')
    await run('delete-journal-entry', { id: second.id })
  })

  it('kapanış geri alınır, yeni yılda fiş varsa uyarır; yeniden kapatınca bakiyeler doğru devreder', async () => {
    await book('2025-02-01', '770', '102', '40')
    expect((await preview(2024)).warnings.join()).toContain('2025 yılında 1 fiş var')
    const open = await reopen(2024)
    expect(open).toMatchObject({ status: 'open', profitBeforeTax: '300.00', problems: [] })
    const y = await year(2024)
    expect(y.periods.filter((p) => p.status !== 'locked').map((p) => p.month)).toEqual([12])
    expect((await sheet('2025-02-28')).openingMissing).toBe(true)
    expect([await balance('770', 2024), await balance('570', 2025)]).toEqual(['200.00', '0.00'])

    await book('2024-12-20', '770', '102', '60')
    expect((await close(2024, '0,00')).netProfit).toBe('240.00')
    const s = await sheet('2025-02-28')
    expect(s).toMatchObject({ isBalanced: true, openingMissing: false })
    expect([account(s.liabilities, '570'), account(s.liabilities, '591')]).toEqual(['240.00', '-40.00'])
  })

  it('elle ayrılmış vergi karşılığı ikinci kez önerilmez', async () => {
    const e = await book('2025-12-30', '691', '370', '15')
    expect(await preview(2025)).toMatchObject({ tax: '0.00', totalTax: '15.00', suggestedTax: '0.00', netProfit: '-55.00' })
    await run('reverse-journal-entry', { id: e.id, version: e.version, reason: 'Karşılık yok', date: '2025-12-30' })
  })

  it('zararla kapanan ikinci yıl; sonraki yılı kapalı olan yıl geri alınamaz; ters bakiye bildirilir', async () => {
    await run('open-fiscal-year', { year: 2026, costSet: '7A' })
    await book('2025-03-01', '102', '120', '700', { partnerId: customer })
    expect((await sheet('2025-12-31')).reversed).toEqual([expect.objectContaining({ accountCode: '120', partnerCount: 1, amount: '100.00' })])
    const { id } = await year(2025)
    const before = await preview(2025)
    const form = { version: String(before.version), profitBeforeTax: before.profitBeforeTax }
    const wrong = await web.post(`/accounting/year-end/${id}/close`, { ...form, tax: 'abc' })
    expect(wrong.status).toBe(422)
    expect((await web.post(`/accounting/year-end/${id}/close`, { ...form, tax: '0,00' })).status).toBe(303)
    const closed = await preview(2025)
    expect(closed).toMatchObject({ status: 'closed', tax: '0.00', netProfit: '-40.00' })
    expect([await balance('580', 2026), await balance('570', 2026)]).toEqual(['40.00', '-240.00'])
    await expect(reopen(2024)).rejects.toThrow('2025 mali yılı da kapalı')
    expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
  })

  it('izinler ve ekranlar', async () => {
    await expect(q('get-balance-sheet', {}, accountant)).rejects.toThrow()
    await expect(q('get-income-statement', {}, accountant)).rejects.toThrow()
    await expect(q('get-year-end', { fiscalYearId: (await year(2024)).id }, accountant)).rejects.toThrow()
    const contains: Array<[string, string]> = [
      ['/accounting/balance-sheet?date=2025-12-31', 'Aktif toplamı'],
      ['/accounting/balance-sheet?date=2025-12-31&compare=none', 'Ters bakiye veren hesaplar'],
      ['/accounting/income-statement?from=2025-01-01&to=2025-12-31', 'Dönem net kârı veya zararı'],
      ['/accounting/trial-balance?from=2025-01-01&to=2025-12-31&closing=exclude', 'Kapanış fişleri'],
      ['/accounting/year-end', 'Kapalı'],
      [`/accounting/year-end/${(await year(2025)).id}`, 'Kapanışı geri al'],
      [`/accounting/year-end/${(await year(2025)).id}`, 'Etkinlik'],
      [`/accounting/year-end/${(await year(2026)).id}`, 'Kapatmadan önce'],
      ['/accounting/periods', 'Kapalı'],
      ['/accounting/settings', 'Vergi karşılığı oranı'],
    ]
    for (const [path, text] of contains) {
      const page = await web.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).toContain(text)
    }
    expect((await web.get('/accounting/balance-sheet?date=2035-01-01')).status).toBe(422)
    const wrongTax = await web.get(`/accounting/year-end/${(await year(2026)).id}?tax=abc`)
    expect(wrongTax.status).toBe(422)
    for (const path of ['balance-sheet/export?date=2025-12-31', 'income-statement/export?from=2025-01-01&to=2025-12-31']) {
      const file = await web.get(`/accounting/${path}`)
      expect(file.headers.get('content-type'), path).toContain('text/csv')
      expect(file.text, path).toContain('2024-12-31')
    }
  })
})
