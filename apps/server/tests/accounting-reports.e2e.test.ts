/**
 * accounting modülü, üçüncü dilim (Modül Kitapçığı accounting): defterler, hesap ekstresi ve mizan (kabul 4 ve 8),
 * KDV mahsubu (kabul 6), madde numarası (iş kuralı 3), masraf merkezi ve elle fişte onay eşiği (iş kuralı 12).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localDate } from '@atlas/sdk'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Entry {
  id: string
  number: string
  journalNo: number | null
  status: string
  version: number
  approvalRequestId: string | null
  lines: Array<{ accountCode: string; debit: string; credit: string; costCenterCode: string }>
}
interface Period {
  id: string
  name: string
  version: number
}
interface Amounts {
  debit: string
  credit: string
  totalDebit: string
  totalCredit: string
  balanceDebit: string
  balanceCredit: string
}
interface Trial {
  isBalanced: boolean
  openingMissing: boolean
  totals: Amounts
  rows: Array<Amounts & { kind: string; code: string; accountCode: string; level: number; partnerId: string | null }>
}
interface Offset {
  status: string
  isStale: boolean
  problem: string
  earlierPending: string[]
  payable: string
  carriedUsed: string
  carriedForward: string
  entry: { id: string; number: string } | null
  lines: Array<{ accountCode: string; debit: string; credit: string }>
}
interface Balance {
  opening: string
  debit: string
  credit: string
  balance: string
}
interface Center {
  id: string
  version: number
}

describe('Genel muhasebe · defterler, mizan ve KDV mahsubu', () => {
  let harness: HttpHarness
  let companyId: string
  let customer: string
  let other: string
  let accountant: string
  let approver: string
  let approverRole: string
  let saleVat: string
  let web: CookieClient
  /** İptal fişi bugünün tarihini alır; iptal testi içinde bulunulan yılda çalışır. */
  const now = localDate(new Date())
  const thisYear = Number(now.slice(0, 4))

  const run = <T>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(`accounting.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) =>
    harness.query<T>(`accounting.${name}.v1`, input, companyId, as)
  const settle = async () => expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
  const period = async (name: string) =>
    (await q<Array<{ periods: Period[] }>>('list-fiscal-years', {})).flatMap((y) => y.periods).find((p) => p.name === name)!
  const draft = (date: string, lines: unknown[], as?: string, over = {}) =>
    run<Entry>('create-journal-entry', { type: 'general', date, lines, ...over }, as)
  const post = (e: Entry, as?: string) => run<Entry>('post-journal-entry', { id: e.id, version: e.version }, as)
  const book = async (date: string, debit: string, credit: string, amount: string, over = {}) =>
    post(await draft(date, [{ accountCode: debit, debit: amount, ...over }, { accountCode: credit, credit: amount }]))
  const balance = async (accountCode: string, to: string, partnerId?: string) =>
    (await q<Balance>('get-account-balance', { accountCode, from: '2026-01-01', to, ...(partnerId ? { partnerId } : {}) }))
      .balance
  const trial = (input = {}) => q<Trial>('get-trial-balance', { from: '2026-01-01', to: '2026-12-31', ...input })
  const offset = async (name: string) => q<Offset>('get-vat-offset', { periodId: (await period(name)).id })
  const createOffset = async (name: string) =>
    run<Offset>('create-vat-offset', { periodId: (await period(name)).id })
  const cancelOffset = async (name: string) =>
    run<Offset>('cancel-vat-offset', { periodId: (await period(name)).id, reason: 'Eksik fatura' })
  const setThreshold = async (approvalThreshold: string) => {
    const { version } = await q<{ version: number }>('get-settings', {})
    await run('update-settings', { version, approvalThreshold })
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance', 'accounting'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const partner = async (name: string, foreignTaxId: string) => {
      const input = { kind: 'company', name, countryCode: 'DE', foreignTaxId, roles: ['customer'] }
      const { id } = await harness.dispatch<{ id: string }>('contacts.create-partner.v1', input, companyId)
      return withInvoiceAddress(harness, companyId, id)
    }
    customer = await partner('Nordwind GmbH', 'DE100000001')
    other = await partner('Südwerk GmbH', 'DE100000002')
    const user = async (name: string, permissions: string[]) => {
      const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name, permissions }, companyId)
      const u = await harness.dispatch<{ id: string }>(
        'base.create-user.v1',
        { name, email: `${name.toLowerCase()}@acme.test`, password: 'Muhasebe-Parola-1' },
        companyId
      )
      await harness.dispatch('base.set-user-roles.v1', { userId: u.id, roleIds: [role.id] }, companyId)
      return { user: u.id, role: role.id }
    }
    accountant = (
      await user('Muhasebeci', [
        'accounting.workspace.read',
        'accounting.entry.read',
        'accounting.entry.create',
        'accounting.entry.post',
        'base.approval.read',
      ])
    ).user
    const a = await user('Onaylayan', ['base.approval.read'])
    approver = a.user
    approverRole = a.role
    const taxes = await harness.query<
      Array<{ id: string; type: string; scope: string; isActive: boolean; rateText: string }>
    >('base.list-taxes.v1', {}, companyId)
    saleVat = taxes.find((t) => t.type === 'vat' && t.isActive && t.rateText === '%20' && ['sale', 'both'].includes(t.scope))!.id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
  })
  afterAll(() => harness?.close())

  it('mali yıl yokken rapor ekranları gerekçesini gösterir', async () => {
    const page = await web.get('/accounting/trial-balance')
    expect(page.status).toBe(422)
    expect(page.text).toContain('Mali yıl açılmamış')
    for (let year = 2026; year <= Math.max(2026, thisYear); year++)
      await run('open-fiscal-year', { year, costSet: '7A' })
  })

  it('mizanda borç ve alacak toplamları eşittir; dönem, kümülatif ve cari kırılımı doğrudur (kabul 8)', async () => {
    await book('2026-01-01', '102', '500', '1000')
    await book('2026-02-10', '120', '600', '400', { partnerId: customer })
    await book('2026-02-11', '120', '600', '100', { partnerId: other })
    await book('2026-02-12', '770', '102', '250,55')
    await draft('2026-02-13', [
      { accountCode: '770', debit: '9999' },
      { accountCode: '102', credit: '9999' },
    ])
    const t = await trial({ from: '2026-02-01', to: '2026-02-28' })
    expect(t.isBalanced).toBe(true)
    expect(t.totals).toEqual({
      debit: '750.55',
      credit: '750.55',
      totalDebit: '1750.55',
      totalCredit: '1750.55',
      balanceDebit: '1500.00',
      balanceCredit: '1500.00',
    })
    expect(t.rows.find((r) => r.code === '102')).toMatchObject({
      debit: '0.00',
      credit: '250.55',
      totalDebit: '1000.00',
      balanceDebit: '749.45',
    })
    const detail = await trial({ level: 'partner' })
    expect(detail.totals.totalDebit).toBe('1750.55')
    expect(detail.rows.filter((r) => r.kind === 'partner').map((r) => [r.accountCode, r.partnerId, r.balanceDebit])).toEqual([
      ['120', customer, '400.00'],
      ['120', other, '100.00'],
    ])
  })

  it('alt hesaplar mizanda ana hesapta toplanır', async () => {
    await run('create-account', { code: '770.01', name: 'Kira' }).then(
      () => Promise.reject(new Error('kayıtlı hesaba alt hesap açıldı')),
      () => undefined
    )
    await run('create-account', { code: '760.01', name: 'Reklam' })
    await run('create-account', { code: '760.02', name: 'Fuar' })
    await book('2026-02-14', '760.01', '102', '30')
    await book('2026-02-14', '760.02', '102', '20')
    const codes = (t: Trial) => t.rows.filter((r) => r.code.startsWith('760')).map((r) => [r.code, r.balanceDebit])
    expect(codes(await trial())).toEqual([['760', '50.00']])
    const sub = await trial({ level: 'sub' })
    expect(codes(sub)).toEqual([
      ['760', '50.00'],
      ['760.01', '30.00'],
      ['760.02', '20.00'],
    ])
    expect(sub.isBalanced).toBe(true)
    expect(await balance('760', '2026-12-31')).toBe('50.00')
    expect(await balance('76', '2026-12-31')).toBe('50.00')
  })

  it('fatura iptalinde mizan iptal öncesine döner (kabul 4)', async () => {
    const year = { from: `${thisYear}-01-01`, to: `${thisYear}-12-31` }
    const balanceNow = async (accountCode: string, partnerId?: string) =>
      (await q<Balance>('get-account-balance', { accountCode, ...year, ...(partnerId ? { partnerId } : {}) })).balance
    const start = Number(await balanceNow('120', customer))
    const before = (await trial(year)).rows.map((r) => [r.code, r.balanceDebit, r.balanceCredit])
    const fin = (name: string, input: unknown) =>
      harness.dispatch<{ id: string; version: number }>(`finance.${name}.v1`, input, companyId)
    const created = await fin('create-invoice', {
      partnerId: customer,
      invoiceDate: now,
      dueDate: now,
      lines: [{ description: 'Hizmet', qty: '1', unitPrice: '10000', taxIds: [saleVat] }],
    })
    const posted = await fin('post-invoice', { id: created.id, version: created.version })
    await settle()
    expect(Number(await balanceNow('120', customer))).toBe(start + 12000)
    expect(await balanceNow('391')).toBe('-2000.00')
    await fin('cancel-invoice', { id: posted.id, version: posted.version, reason: 'Hatalı' })
    await settle()
    const after = await trial(year)
    expect(after.isBalanced).toBe(true)
    // İptal edilen fişin hesapları sıfır bakiyeyle mizanda kalır.
    const open = after.rows.filter((r) => /[1-9]/.test(r.balanceDebit + r.balanceCredit))
    expect(open.map((r) => [r.code, r.balanceDebit, r.balanceCredit])).toEqual(before)
    expect(await balanceNow('391')).toBe('0.00')
  })

  it('hesap ekstresi ve büyük defter devirle başlar, yürüyen bakiyeyle kapanır', async () => {
    interface Section {
      accountCode: string
      opening: string
      balance: string
      lines: Array<{ date: string; balance: string }>
    }
    const input = { from: '2026-02-01', to: '2026-02-14' }
    const s = await q<Section>('get-account-statement', { ...input, accountCode: '102' })
    expect(s.opening).toBe('1000.00')
    expect(s.lines.map((l) => l.balance)).toEqual(['749.45', '719.45', '699.45'])
    expect(s.balance).toBe('699.45')
    const mine = await q<Section>('get-account-statement', { ...input, accountCode: '120', partnerId: other })
    expect(mine.balance).toBe('100.00')
    const ledger = await q<{ sections: Section[] }>('get-general-ledger', input)
    expect(ledger.sections.map((x) => x.accountCode)).toEqual(['102', '120', '500', '600', '760', '770'])
    // Hareketi olmayan hesap devriyle görünür.
    expect(ledger.sections.find((x) => x.accountCode === '500')).toMatchObject({ opening: '-1000.00', lines: [] })
    const one = await q<{ sections: Section[] }>('get-general-ledger', { ...input, accountCode: '12' })
    expect(one.sections.map((x) => x.accountCode)).toEqual(['120'])
    await expect(q('get-account-statement', { ...input, accountCode: '999' })).rejects.toThrow(/bulunamadı/)
    await expect(trial({ from: '2026-12-01', to: '2027-01-31' })).rejects.toThrow()
  })

  it('ay sonu mahsubu 191 ve 391 bakiyesini sıfırlar, farkı 190 ya da 360 hesabına aktarır (kabul 6)', async () => {
    // Mart: indirilecek fazla → 190. Nisan: hesaplanan fazla → önce 190, kalan 360.
    await book('2026-03-05', '191', '102', '300')
    await book('2026-03-06', '102', '391', '200')
    await book('2026-04-05', '102', '391', '500')
    await book('2026-04-06', '191', '102', '150')

    const april = await offset('Nisan 2026')
    expect(april).toMatchObject({ status: 'pending', earlierPending: ['Mart 2026'] })
    const march = await createOffset('Mart 2026')
    expect(march).toMatchObject({ status: 'done', isStale: false, carriedForward: '100.00', payable: '0.00' })
    expect(march.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['391', '200.00', '0.00'],
      ['190', '100.00', '0.00'],
      ['191', '0.00', '300.00'],
    ])
    for (const [code, expected] of [
      ['191', '0.00'],
      ['391', '0.00'],
      ['190', '100.00'],
    ] as const)
      expect(await balance(code, '2026-03-31'), code).toBe(expected)

    expect(await createOffset('Nisan 2026')).toMatchObject({ carriedUsed: '100.00', payable: '250.00', earlierPending: [] })
    expect(await balance('190', '2026-04-30')).toBe('0.00')
    expect(await balance('191', '2026-04-30')).toBe('0.00')
    expect(await balance('391', '2026-04-30')).toBe('0.00')
    expect(await balance('360', '2026-04-30')).toBe('-250.00')
    expect((await trial()).isBalanced).toBe(true)
  })

  it('mahsup iki kez yapılmaz; sonradan KDV girilince yenilenmesi gerekir, iptal sondan başa yapılır', async () => {
    await expect(createOffset('Nisan 2026')).rejects.toThrow(/yapılmış/)
    await expect(createOffset('Haziran 2026')).rejects.toThrow(/bakiye yok/)
    await expect(cancelOffset('Mart 2026')).rejects.toThrow(/Nisan 2026/)
    const { entry } = await offset('Nisan 2026')
    const e = await q<Entry>('get-journal-entry', { id: entry!.id })
    await expect(run('reverse-journal-entry', { id: e.id, version: e.version, reason: 'x' })).rejects.toThrow(/KDV mahsubu/)

    await book('2026-04-20', '191', '102', '50')
    expect((await offset('Nisan 2026')).isStale).toBe(true)
    const cancelled = await cancelOffset('Nisan 2026')
    expect(cancelled).toMatchObject({ status: 'pending', entry: null, payable: '200.00' })
    expect(await balance('391', '2026-04-30')).toBe('-500.00')
    expect(await createOffset('Nisan 2026')).toMatchObject({ status: 'done', isStale: false, payable: '200.00' })
  })

  it('madde numarası sırayla kilitlenen dönemlerde kesinleşir, dönem açılınca geri alınır (iş kuralı 3)', async () => {
    interface Book {
      entries: Array<{ number: string; journalNo: number; isFinal: boolean; date: string }>
      totalDebit: string
      totalCredit: string
    }
    const journal = () => q<Book>('get-journal-book', { from: '2026-01-01', to: '2026-03-31' })
    const lock = async (name: string) => {
      const p = await period(name)
      await run('lock-period', { id: p.id, version: p.version, mode: 'full' })
    }
    // Sonradan girilen eski tarihli fiş, tarih sırasındaki yerine yerleşir.
    const late = await book('2026-01-15', '102', '500', '5')
    const first = await journal()
    expect(first.totalDebit).toBe(first.totalCredit)
    expect(first.entries.map((e) => e.journalNo)).toEqual(first.entries.map((_, i) => i + 1))
    expect(first.entries[1]!.number).toBe(late.number)
    expect(first.entries.some((e) => e.isFinal)).toBe(false)

    await lock('Mart 2026')
    expect((await journal()).entries.some((e) => e.isFinal)).toBe(false)
    await lock('Ocak 2026')
    expect((await journal()).entries.filter((e) => e.isFinal)).toHaveLength(2)
    expect((await q<Entry>('get-journal-entry', { id: late.id })).journalNo).toBe(2)

    const drafts = await q<Entry[]>('list-journal-entries', { status: 'draft' })
    for (const d of drafts) await run('delete-journal-entry', { id: d.id })
    await lock('Şubat 2026')
    const all = await journal()
    expect(all.entries.every((e) => e.isFinal)).toBe(true)
    const feb = await period('Şubat 2026')
    await run('reopen-period', { id: feb.id, version: feb.version, reason: 'Düzeltme' })
    expect((await journal()).entries.filter((e) => e.isFinal)).toHaveLength(2)
  })

  it('masraf merkezi fiş satırında seçilir, zorunlu hesapta aranır, ekstreyi alt merkezleriyle süzer', async () => {
    const center = (code: string, parentId?: string) =>
      run<Center>('create-cost-center', { code, name: `Merkez ${code}`, type: 'sales', ...(parentId ? { parentId } : {}) })
    const sales = await center('SAT')
    const aegean = await center('SAT-EGE', sales.id)
    await expect(center('SAT')).rejects.toThrow()
    await expect(
      run('update-cost-center', { id: sales.id, version: sales.version, code: 'SAT', name: 'Satış', type: 'sales', parentId: aegean.id })
    ).rejects.toThrow()
    const account = await run<{ id: string; version: number }>('create-account', {
      code: '760.03',
      name: 'Seyahat',
      requiresCostCenter: true,
    })
    expect(account).toMatchObject({ requiresCostCenter: true })
    await expect(book('2026-05-05', '760.03', '102', '40')).rejects.toThrow()
    const e = await book('2026-05-05', '760.03', '102', '40', { costCenterId: aegean.id })
    expect(e.lines[0]!.costCenterCode).toBe('SAT-EGE')
    const s = await q<Balance>('get-account-statement', {
      accountCode: '760',
      from: '2026-01-01',
      to: '2026-05-31',
      costCenterId: sales.id,
    })
    expect(s.balance).toBe('40.00')
    await expect(run('delete-cost-center', { id: aegean.id })).rejects.toThrow(/kullanılan/)
    await expect(run('delete-cost-center', { id: sales.id })).rejects.toThrow(/Altında/)
  })

  it('onay eşiğindeki elle fiş onayla kesinleşir; eşiğin altındaki doğrudan (iş kuralı 12)', async () => {
    await setThreshold('5000')
    const lines = (amount: string) => [
      { accountCode: '102', debit: amount },
      { accountCode: '500', credit: amount },
    ]
    const big = () => draft('2026-06-05', lines('5000'), accountant)
    expect((await post(await draft('2026-06-05', lines('4999,99'), accountant), accountant)).status).toBe('posted')
    const first = await big()
    await expect(post(first, accountant)).rejects.toThrow(/onay kuralı yok/)
    await harness.dispatch(
      'base.create-approval-rule.v1',
      {
        name: 'Elle fiş',
        documentType: 'accounting.journal-entry',
        priority: 1,
        steps: [{ approverType: 'role_any', approverId: approverRole }],
      },
      companyId
    )
    const waiting = await post(first, accountant)
    expect(waiting).toMatchObject({ status: 'draft', number: '' })
    expect(waiting.approvalRequestId).toBeTruthy()
    await expect(run('delete-journal-entry', { id: first.id })).rejects.toThrow(/onay bekliyor/)
    await expect(post(waiting, accountant)).rejects.toThrow(/onay bekliyor/)
    await harness.dispatch('base.approve-request.v1', { id: waiting.approvalRequestId }, companyId, approver)
    await settle()
    const done = await q<Entry>('get-journal-entry', { id: first.id })
    expect(done).toMatchObject({ status: 'posted', approvalRequestId: null })
    expect(done.number).not.toBe('')

    const second = await post(await big(), accountant)
    await harness.dispatch(
      'base.reject-request.v1',
      { id: second.approvalRequestId, comment: 'Dayanağı yok' },
      companyId,
      approver
    )
    await settle()
    const back = await q<Entry>('get-journal-entry', { id: second.id })
    expect(back).toMatchObject({ status: 'draft', approvalRequestId: null })
    await run('delete-journal-entry', { id: back.id })

    const third = await post(await big(), accountant)
    await harness.dispatch('base.withdraw-approval.v1', { id: third.approvalRequestId }, companyId, accountant)
    await settle()
    expect((await q<Entry>('get-journal-entry', { id: third.id })).approvalRequestId).toBeNull()
    await run('delete-journal-entry', { id: third.id })
    await setThreshold('')
  })

  it('parametreler: fark hesapları 360 ve 190 altından, kayıt alan hesap olmalı', async () => {
    const { version } = await q<{ version: number }>('get-settings', {})
    await expect(run('update-settings', { version, vatPayableAccountCode: '320' })).rejects.toThrow()
    await expect(run('update-settings', { version, vatPayableAccountCode: '360.09' })).rejects.toThrow()
    await expect(run('update-settings', { version: version + 5, approvalThreshold: '1' })).rejects.toThrow()
  })

  it('izinler: rapor, mahsup ve parametreler ayrı izin ister', async () => {
    await expect(q('get-trial-balance', {}, accountant)).rejects.toThrow()
    await expect(q('get-journal-book', {}, accountant)).rejects.toThrow()
    await expect(q('list-vat-offsets', {}, accountant)).rejects.toThrow()
    await expect(q('get-settings', {}, accountant)).rejects.toThrow()
    await expect(run('create-cost-center', { code: 'X', name: 'X', type: 'admin' }, accountant)).rejects.toThrow()
  })

  it('ekranlar ve dışa aktarma', async () => {
    const range = 'from=2026-01-01&to=2026-12-31'
    const contains: Array<[string, string]> = [
      [`/accounting/journal-book?${range}`, 'Madde numarası geçicidir'],
      [`/accounting/general-ledger?${range}`, 'Devir'],
      ['/accounting/account-statement', 'Hesap seçin'],
      [`/accounting/account-statement?accountCode=102&${range}`, 'Toplam'],
      [`/accounting/trial-balance?${range}&level=partner`, 'Nordwind GmbH'],
      ['/accounting/vat-offsets?year=2026', 'Mahsup edildi'],
      [`/accounting/vat-offsets/${(await period('Nisan 2026')).id}`, 'Mahsubu iptal et'],
      ['/accounting/cost-centers', 'SAT-EGE'],
      ['/accounting/cost-centers/new', 'Üst merkez'],
      ['/accounting/settings', 'Onay eşiği'],
      ['/accounting/entries/new', 'Masraf merkezi'],
      ['/accounting/workspace', 'Mizan toplamı'],
    ]
    for (const [path, text] of contains) {
      const page = await web.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).toContain(text)
    }
    const wrong = await web.get('/accounting/trial-balance?from=2030-01-01')
    expect(wrong.status).toBe(422)
    expect(wrong.text).toContain('2030 mali yılı açılmamış')
    for (const path of ['journal-book', 'general-ledger', 'trial-balance']) {
      const file = await web.get(`/accounting/${path}/export?${range}`)
      expect(file.status, path).toBe(200)
      expect(file.headers.get('content-type'), path).toContain('text/csv')
      expect(file.text, path).toContain('102')
    }
    expect((await web.get(`/accounting/account-statement/export?accountCode=102&${range}`)).text).toContain('Devir')
  })

  it('önceki yılın bakiyeleri devredilmemişse uyarır; açılış fişi kesinleşince uyarı kalkar', async () => {
    if (thisYear < 2027) await run('open-fiscal-year', { year: 2027, costSet: '7A' })
    const next = () => trial({ from: '2027-01-01', to: '2027-01-31' })
    expect((await next()).openingMissing).toBe(true)
    const lines = [
      { accountCode: '102', debit: '10' },
      { accountCode: '500', credit: '10' },
    ]
    await post(await draft('2027-01-01', lines, undefined, { type: 'opening' }))
    expect((await next()).openingMissing).toBe(false)
  })
})
