/**
 * Bordrodan muhasebe fişi (Modül Kitapçığı 17, iş kuralları 4–7; Modül Kitapçığı 23, iş kuralı 10; ADR-0032). Tutarlar
 * 2026 parametreleriyledir.
 */
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Doc {
  id: string
  version: number
}
interface Entry extends Doc {
  status: string
  date: string
  totalDebit: string
  totalCredit: string
  reversalOf: { id: string } | null
  lines: Array<{ accountCode: string; debit: string; credit: string; costCenterCode: string; description: string }>
}
interface PostingEvent extends Doc {
  status: string
  error: string
  eventType: string
}
type Slip = Record<'gross' | 'payable' | 'deductions' | 'employerCost' | 'incentiveAmount', string>

const cents = (v: string) => Math.round(Number(v) * 100)

describe('Genel muhasebe · bordrodan fiş', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  let period: string
  let second: string
  const people: Record<string, string> = {}

  const cmd = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`${name}.v1`, input, companyId, user)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const settle = async () => {
    for (let i = 0; i < 3; i++) expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
  }
  const source = (id: string) => ({ module: 'payroll', type: 'payroll_period', id })
  const entries = (id = period) => q<Entry[]>('accounting.get-entries-by-source', source(id))
  const events = (id = period) => q<PostingEvent[]>('accounting.list-posting-events', { source: source(id) })
  const act = async (name: string, id = period, over: Record<string, unknown> = {}, user?: string) => {
    const { version } = await q<Doc>('payroll.get-period', { id })
    await cmd(`payroll.${name}-period`, { id, version, ...over }, user)
    await settle()
  }
  const live = async (id = period) => (await entries(id)).find((e) => e.status === 'posted' && !e.reversalOf)!
  const byAccount = (e: Entry, side: 'debit' | 'credit') => {
    const out: Record<string, number> = {}
    for (const l of e.lines) if (cents(l[side])) out[l.accountCode] = (out[l.accountCode] ?? 0) + cents(l[side])
    return out
  }
  const accountingPeriod = async (month: number) =>
    (await q<Array<{ year: number; periods: Array<Doc & { month: number }> }>>('accounting.list-fiscal-years')).find((y) => y.year === 2026)!.periods.find((p) => p.month === month)!

  beforeAll(async () => {
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'product', 'finance', 'hr', 'payroll', 'accounting'],
      env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` },
    })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })
    ).companyId
    admin = (await q<Doc[]>('base.list-users'))[0]!.id
    for (const name of ['termination-codes', 'leave-types', 'holidays']) await cmd(`hr.load-default-${name}`, {})
    await cmd('payroll.load-default-items', {})
    await cmd('payroll.load-parameter-pack', {})
    const position = (await cmd('hr.create-position', { code: 'UZM', name: 'Uzman' })).id
    const incentive = (await q<Doc[]>('payroll.list-incentives'))[0]!.id
    for (const [name, costCenter, over] of [
      ['Üretim', 'URT', { incentiveId: incentive }],
      ['Satış', 'SAT', { besRate: '3' }],
      ['Yönetim', '', {}],
    ] as const) {
      const departmentId = (await cmd('hr.create-department', { code: name === 'Üretim' ? 'URT' : name === 'Satış' ? 'SAT' : 'YON', name, costCenter })).id
      const e = await cmd('hr.create-employee', { firstName: name, lastName: 'Yılmaz', birthDate: '1990-05-01' })
      const draft = await cmd('hr.create-employment', { employeeId: e.id, startDate: '2025-01-01', departmentId, positionId: position, contractType: 'indefinite', workType: 'full', sgkNo: '123', sgkWorkplace: '1' })
      await cmd('hr.start-employment', { id: draft.id, version: draft.version })
      await cmd('payroll.create-contract', { employeeId: e.id, validFrom: '2026-01-01', isMinimumWage: false, wageType: 'gross', wagePeriod: 'monthly', sgkStatus: 'normal', amount: '80000', ...over })
      people[name] = e.id
    }
    await settle()
    period = (await cmd('payroll.create-period', { month: '2026-01' })).id
    const items = Object.fromEntries((await q<Array<{ id: string; code: string }>>('payroll.list-items')).map((i) => [i.code, i.id]))
    const damage = await cmd('payroll.create-item', { code: 'HASAR', name: 'Hasar tahsili', kind: 'deduction', accountRole: 'receivable' })
    for (const [itemId, amount] of [[items.SENDIKA, '500'], [damage.id, '750']] as const)
      await cmd('payroll.create-adjustment', { periodId: period, employeeId: people.Satış, itemId, amount })
    await cmd('payroll.create-advance', { employeeId: people.Yönetim, paidOn: '2026-01-10', amount: '3000', installments: 1 })
    await cmd('payroll.create-garnishment', { employeeId: people.Yönetim, kind: 'alimony', fileNo: '2026/2', office: 'İzmir 2. İcra', receivedOn: '2026-01-01', monthlyAmount: '4000', priority: 1 })
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 180_000)
  afterAll(() => harness?.close())

  it('mali yıl ve masraf merkezi yokken olay gerekçesiyle eşlenemez; tamamlanıp yeniden işlenince fişi oluşur', async () => {
    await act('calculate')
    await act('approve', period, {}, admin)
    await act('post')
    expect(await events()).toMatchObject([{ status: 'failed', error: expect.stringMatching(/"SAT".*tanımlı değil.*"URT".*tanımlı değil/) }])
    await cmd('accounting.create-cost-center', { code: 'URT', name: 'Üretim', type: 'production' })
    await cmd('accounting.create-cost-center', { code: 'SAT', name: 'Satış', type: 'sales' })
    await cmd('accounting.reprocess-posting-events', {})
    expect((await events())[0]).toMatchObject({ status: 'failed', error: '2026 mali yılı açılmamış' })
    await cmd('accounting.open-fiscal-year', { year: 2026, costSet: '7A' })
    // İptalin ters kaydı bugüne tarihlenir
    const today = new Date().getFullYear()
    if (today > 2026) await cmd('accounting.open-fiscal-year', { year: today, costSet: '7A' })
    expect(await cmd('accounting.reprocess-posting-events', {})).toMatchObject({ posted: 1, failed: 0 })
  })

  it('fiş ayın son günündedir, bordro toplamlarıyla kuruşu kuruşuna tutar ve gider masraf merkezine yazılır', async () => {
    const entry = await live()
    expect(entry.date).toBe('2026-01-31')
    expect(entry.totalDebit).toBe(entry.totalCredit)
    const slips = await q<Slip[]>('payroll.list-slips', { periodId: period })
    const total = (key: keyof Slip) => slips.reduce((sum, s) => sum + cents(s[key]), 0)
    const [debit, credit] = [byAccount(entry, 'debit'), byAccount(entry, 'credit')]
    expect(Object.keys(debit).sort()).toEqual(['730', '760', '770'])
    // İşveren maliyeti teşvik düşülmüş tutardır; fişte teşvik 602'ye gelir yazılır.
    expect(total('incentiveAmount')).toBeGreaterThan(0)
    expect(credit['602']).toBe(total('incentiveAmount'))
    expect(Object.values(debit).reduce((a, b) => a + b)).toBe(total('employerCost') + total('incentiveAmount'))
    expect(credit['335']).toBe(total('payable'))
    expect(credit['196']).toBe(3000_00)
    expect(credit['135']).toBe(750_00)
    expect(credit['196']! + credit['135']! + credit['369']!).toBe(total('deductions'))
    expect(entry.lines.filter((l) => cents(l.debit)).map((l) => [l.accountCode, l.costCenterCode]).sort()).toEqual([['730', 'URT'], ['760', 'SAT'], ['770', '']])
    expect(JSON.stringify(entry)).not.toContain('Yılmaz')
  })

  it('tek fişle ödenen net ücret 335, personel avansı 196 hesabına yazılır (ADR-0071), ikinci kez gider yazılmaz; elle açılan fiş kuralını bekler', async () => {
    const bank = (await cmd('finance.create-bank-account', { code: 'BNK', name: 'Banka', currencyCode: 'TRY', type: 'current' })).id
    const requests = await q<Array<{ id: string }>>('finance.list-payment-requests', { status: 'open' })
    const cashEntry = async (id: string) => q<Entry[]>('accounting.get-entries-by-source', { module: 'finance', type: 'cash_entry', id })
    const paid = await cmd<{ cashEntryId: string }>('finance.pay-payment-requests', { ids: requests.map((r) => r.id), bankAccountId: bank, date: '2026-01-31' })
    await settle()
    const [entry] = await cashEntry(paid.cashEntryId)
    const net = byAccount(await live(), 'credit')['335']
    // İcra kesintisi tahakkukta 369'a yazılmıştı; icra dairesine ödenince kapanır (ADR-0085).
    expect(byAccount(entry!, 'debit')).toEqual({ 196: 300000, 335: net, 369: 400000 })
    expect(byAccount(entry!, 'credit')).toEqual({ 102: net! + 300000 + 400000 })
    const doc = await q<Doc>('finance.get-cash-entry', { id: paid.cashEntryId })
    await cmd('finance.cancel-cash-entry', { id: doc.id, version: doc.version, reason: 'Deneme' })
    const manual = await cmd('finance.create-cash-entry', { type: 'out', bankAccountId: bank, amount: '10', date: '2026-01-31' })
    await cmd('finance.post-cash-entry', { id: manual.id, version: manual.version })
    await settle()
    expect(await cashEntry(manual.id)).toEqual([])
    const failed = (await q<Array<{ id: string; version: number; status: string }>>('accounting.list-posting-events', { status: 'failed' }))[0]!
    await cmd('accounting.skip-posting-event', { id: failed.id, version: failed.version, reason: 'Deneme fişi' })
  })

  it('geri alınan bordronun fişi aynı aya ters kaydedilir; yeniden kesinleşince yeni fişi oluşur', async () => {
    const first = await live()
    await act('reverse', period, { reverseReason: 'Prim unutuldu' })
    let all = await entries()
    expect(all.find((e) => e.id === first.id)!.status).toBe('reversed')
    expect(all.find((e) => e.reversalOf?.id === first.id)).toMatchObject({ date: '2026-01-31', totalDebit: first.totalDebit })
    await act('approve', period, {}, admin)
    await act('post')
    const again = await live()
    expect(again.id).not.toBe(first.id)
    // İkinci geri alma son fişi ters kaydeder.
    await act('reverse', period, { reverseReason: 'Tekrar' })
    all = await entries()
    expect(all).toHaveLength(4)
    expect(all.filter((e) => e.reversalOf).map((e) => e.reversalOf!.id).sort()).toEqual([first.id, again.id].sort())
    await act('approve', period, {}, admin)
    await act('post')
    expect((await events()).every((e) => e.status === 'posted')).toBe(true)
  })

  it('eşlenemeden geri alınıp yeniden kesinleşen bordroda yeniden işleme yalnızca son fişi açık bırakır', async () => {
    second = (await cmd('payroll.create-period', { month: '2026-02' })).id
    const center = (await q<Array<Doc & { code: string }>>('accounting.list-cost-centers')).find((c) => c.code === 'URT')!
    const setActive = async (isActive: boolean) => {
      const { version } = (await q<Doc[]>('accounting.list-cost-centers')).find((c) => c.id === center.id)!
      await cmd('accounting.update-cost-center', { id: center.id, version, code: 'URT', name: 'Üretim', type: 'production', isActive })
    }
    await setActive(false)
    await act('calculate', second)
    await act('approve', second, {}, admin)
    await act('post', second)
    await act('reverse', second, { reverseReason: 'Deneme' })
    expect((await events(second)).map((e) => e.status)).toEqual(['failed', 'failed'])
    await setActive(true)
    await act('approve', second, {}, admin)
    await act('post', second)
    const last = await live(second)
    expect(await cmd('accounting.reprocess-posting-events', {})).toMatchObject({ posted: 2, failed: 0 })
    expect((await live(second)).id).toBe(last.id)
    expect((await entries(second)).filter((e) => e.status === 'posted' && !e.reversalOf)).toHaveLength(1)
  })

  it('kilitli muhasebe döneminin bordrosu geri alınamaz ve kesinleşemez', async () => {
    const lock = async () => cmd('accounting.lock-period', { id: (await accountingPeriod(2)).id, version: (await accountingPeriod(2)).version, mode: 'full' })
    const open = async () => cmd('accounting.reopen-period', { id: (await accountingPeriod(2)).id, version: (await accountingPeriod(2)).version, reason: 'Düzeltme' })
    await lock()
    await expect(act('reverse', second, { reverseReason: 'Geç' })).rejects.toThrow(/kilitli/)
    await open()
    await act('reverse', second, { reverseReason: 'Geç' })
    await act('approve', second, {}, admin)
    await lock()
    await expect(act('post', second)).rejects.toThrow(/kilitli/)
    await open()
    await act('post', second)
    expect((await live(second)).status).toBe('posted')
  })

  it('masraf merkezi koşullu kural o merkezin giderini başka hesaba yazar; kullanılan merkez silinemez', async () => {
    const center = await cmd('accounting.create-cost-center', { code: 'MNT', name: 'Montaj', type: 'production' })
    const rule = { accountRole: 'payroll_cost_production', accountCode: '720', costCenterId: center.id }
    await expect(cmd('accounting.create-mapping-rule', { ...rule, accountRole: 'payroll_net' })).rejects.toThrow()
    await cmd('accounting.create-mapping-rule', rule)
    await expect(cmd('accounting.delete-cost-center', { id: center.id })).rejects.toThrow(/kuralında kullanılan/)
    const department = (await q<Array<Doc & { code: string }>>('hr.list-departments')).find((d) => d.code === 'URT')!
    await cmd('hr.update-department', { id: department.id, version: department.version, code: 'URT', name: 'Üretim', costCenter: 'MNT' })
    await act('reverse', second, { reverseReason: 'Merkez değişti' })
    await act('reopen', second)
    await act('calculate', second)
    await act('approve', second, {}, admin)
    await act('post', second)
    expect((await live(second)).lines.filter((l) => cents(l.debit)).map((l) => [l.accountCode, l.costCenterCode]).sort()).toEqual([['720', 'MNT'], ['760', 'SAT'], ['770', '']])
  })

  it('çıkış hesabı son çalışma gününe fiş yazar; geri alınınca ters kaydedilir, düzeltilip yeniden kesinleşir', async () => {
    const employeeId = people.Satış!
    const input = { employeeId, hiredOn: '2025-01-01', lastDay: '2026-04-15', monthlyWage: '80000', severanceDue: true, noticeDue: true, unusedLeaveDays: '6' }
    interface Termination extends Doc { status: string; severance: string; noticePay: string; leavePay: string; sgkTotal: string; sgkEmployer: string; incomeTax: string; stampTax: string; net: string }
    const get = () => q<Termination>('payroll.get-termination', { id })
    const entriesOf = () => q<Entry[]>('accounting.get-entries-by-source', { module: 'payroll', type: 'termination', id })
    const { id } = await cmd('payroll.create-termination', input)
    await cmd('payroll.approve-termination', { id, version: (await get()).version })
    await settle()
    const t = await get()
    const [entry] = await entriesOf()
    expect(entry!.date).toBe('2026-04-15')
    expect(entry!.totalDebit).toBe(entry!.totalCredit)
    const [debit, credit] = [byAccount(entry!, 'debit'), byAccount(entry!, 'credit')]
    expect(debit).toEqual({ 760: cents(t.severance) + cents(t.noticePay) + cents(t.leavePay) + cents(t.sgkEmployer) })
    expect(credit['335']).toBe(cents(t.net))
    expect(credit['360']).toBe(cents(t.incomeTax) + cents(t.stampTax))
    expect(JSON.stringify(entry)).not.toContain('Yılmaz')
    expect((await web.get(`/payroll/terminations/${id}`)).text).toContain('data-panel="accounting.termination-entries"')

    await cmd('payroll.reverse-termination', { id, version: t.version, reverseReason: 'İzin günü yanlış' })
    await settle()
    expect((await entriesOf()).find((e) => e.reversalOf?.id === entry!.id)).toMatchObject({ date: '2026-04-15', totalDebit: entry!.totalDebit })
    await cmd('payroll.update-termination', { id, version: (await get()).version, ...input, unusedLeaveDays: '3' })
    await cmd('payroll.approve-termination', { id, version: (await get()).version })
    await settle()
    const again = (await entriesOf()).find((e) => e.status === 'posted' && !e.reversalOf)!
    expect(cents(again.totalDebit)).toBeLessThan(cents(entry!.totalDebit))
  })

  it('ekranlar: dönem sayfasında muhasebe kaydı, kural formunda masraf merkezi', async () => {
    const page = await web.get(`/payroll/periods/${period}`)
    expect(page.status).toBe(200)
    const html = page.text
    expect(html).toContain('data-panel="accounting.payroll-entries"')
    expect(html).toContain('Personele Borçlar')
    expect((await web.get('/accounting/mapping-rules/new')).text).toContain('costCenterId')
  })
})
