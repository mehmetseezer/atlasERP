/** payroll modülü (Modül Kitapçığı 23). Kabul kriterleri "kabul N" ile işaretlidir. Tutarlar 2026 parametreleriyledir. */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Personel-Parola-1'
const IBAN = 'TR330006100519786457841326'

interface Doc {
  id: string
  version: number
  number: string
  status: string
}
interface Period extends Doc {
  month: string
  paymentDate: string
  netTotal: string | null
  approvalNote: string
}
interface Slip extends Record<string, unknown> {
  id: string
  employeeId: string
  days: number
  gross: string
  sgkBase: string
  taxBase: string
  taxPrior: string
  tax: string
  taxExemption: string
  stamp: string
  stampExemption: string
  net: string
  deductions: string
  payable: string
  employerCost: string
  missingDayCode: string | null
}
interface Timesheet extends Doc {
  employeeId: string
  periodId: string
  source: string
  sgkDays: number
  employedDays: number
  workedDays: number
  weekendDays: number
  holidayDays: number
  paidLeaveDays: number
  unpaidLeaveDays: number
  sickDays: number
  missingDayCode: string | null
  note: string
}
interface Termination extends Doc {
  employeeId: string
  noticeWeeks: number | null
  severance: string | null
  noticePay: string | null
  leavePay: string | null
  taxBase: string | null
  incomeTax: string | null
  net: string | null
  notes: string
}
interface PaymentRequest {
  id: string
  payeeName: string
  amount: string
  sourceNo: string
  cashEntryId: string | null
}

describe('Bordro', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let department: string
  let position: string
  let leaveTypes: Record<string, string>
  let items: Record<string, string>
  let bank: string
  const users: Record<string, string> = {}
  const people: Record<string, string> = {}

  const cmd = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`${name}.v1`, input, companyId, user)
  const q = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`${name}.v1`, input, companyId, user)
  const run = <T = Doc>(name: string, input: unknown, user?: string) => cmd<T>(`payroll.${name}`, input, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => q<T>(`payroll.${name}`, input, user)
  const db = <T>(sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare(sql).all(...args) as T[]
    file.close()
    return rows
  }
  const deliver = async () => {
    for (let i = 0; i < 3; i++) await harness.drainOutbox()
  }
  const events = <T>(name: string) => db<{ payload: string }>('SELECT payload FROM core_outbox WHERE event_name = ? ORDER BY rowid', name).map((r) => JSON.parse(r.payload) as T)
  const hire = async (name: string, startDate: string) => {
    const e = await cmd('hr.create-employee', { firstName: name, lastName: 'Yılmaz', birthDate: '1990-05-01' })
    const draft = await cmd('hr.create-employment', { employeeId: e.id, startDate, departmentId: department, positionId: position, contractType: 'indefinite', workType: 'full', sgkNo: '123', sgkWorkplace: '1' })
    await cmd('hr.start-employment', { id: draft.id, version: draft.version })
    await deliver()
    people[name] = e.id
    return e.id
  }
  const contract = (employeeId: string, over: Record<string, unknown> = {}) =>
    run('create-contract', { employeeId, validFrom: '2026-01-01', isMinimumWage: false, wageType: 'gross', wagePeriod: 'monthly', sgkStatus: 'normal', ...over })
  const leave = async (employeeId: string, type: string, startDate: string, endDate: string, over: Record<string, unknown> = {}) => {
    const draft = await cmd('hr.create-leave-request', { employeeId, typeId: leaveTypes[type], startDate, endDate, ...over })
    const sent = await cmd('hr.submit-leave-request', { id: draft.id, version: draft.version })
    const done = await cmd('hr.approve-leave-request', { id: sent.id, version: sent.version }, users.admin)
    await deliver()
    return done
  }
  const period = (id: string) => ask<Period>('get-period', { id })
  const act = async (name: string, id: string, over: Record<string, unknown> = {}, user?: string) => run<Period>(`${name}-period`, { id, version: (await period(id)).version, ...over }, user)
  const slip = async (periodId: string, name: string) => (await ask<Slip[]>('list-slips', { periodId })).find((s) => s.employeeId === people[name])!
  const sheet = async (periodId: string, name: string) => (await ask<Timesheet[]>('list-timesheets')).find((s) => s.periodId === periodId && s.employeeId === people[name])!
  const sheetInput = ({ id, version, periodId, employeeId, employedDays, workedDays, weekendDays, holidayDays, paidLeaveDays, unpaidLeaveDays, sickDays, missingDayCode, note }: Timesheet) => ({ id, version, periodId, employeeId, employedDays, workedDays, weekendDays, holidayDays, paidLeaveDays, unpaidLeaveDays, sickDays, ...(missingDayCode ? { missingDayCode } : {}), note })
  const finish = async (id: string) => {
    await act('calculate', id)
    await act('approve', id, {}, users.admin)
    return act('post', id)
  }
  const account = async (name: string, permissions: string[]) => {
    const role = await cmd('base.create-role', { name: `Rol ${name}`, permissions })
    const user = await cmd('base.create-user', { name, email: `${name}@acme.test`, password: PASSWORD })
    await cmd('base.set-user-roles', { userId: user.id, roleIds: [role.id] })
    users[name] = user.id
    const client = harness.client()
    await client.login(`${name}@acme.test`, PASSWORD)
    return client
  }
  let january: string
  let february: string

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'hr', 'payroll'], env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` } })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })
    ).companyId
    users.admin = (await q<Array<{ id: string }>>('base.list-users'))[0]!.id
    for (const name of ['termination-codes', 'leave-types', 'holidays']) await cmd(`hr.load-default-${name}`, {})
    leaveTypes = Object.fromEntries((await q<Array<{ id: string; code: string }>>('hr.list-leave-types')).map((t) => [t.code, t.id]))
    department = (await cmd('hr.create-department', { code: 'OPR', name: 'Operasyon', costCenter: 'MM-10' })).id
    position = (await cmd('hr.create-position', { code: 'UZM', name: 'Uzman' })).id
    await run('load-default-items', {})
    items = Object.fromEntries((await ask<Array<{ id: string; code: string }>>('list-items')).map((i) => [i.code, i.id]))
    bank = (await cmd('finance.create-bank-account', { code: 'BNK', name: 'Vadesiz', type: 'current', currencyCode: 'TRY', openingBalance: '5000000' })).id
    for (const name of ['Asgari', 'Net', 'Yüksek', 'İzinli']) await hire(name, '2025-01-01')
    await contract(people.Asgari!, { isMinimumWage: true })
    await contract(people.Net!, { wageType: 'net', amount: '61234.57' })
    await contract(people['Yüksek']!, { amount: '150000' })
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 180_000)
  afterAll(() => harness?.close())

  it('kabul 7: parametresi girilmemiş yıl hesaplanamaz, eksik parametre adıyla gösterilir', async () => {
    january = (await run<Period>('create-period', { month: '2026-01' })).id
    expect(await period(january)).toMatchObject({ status: 'open', paymentDate: '2026-01-31' })
    await expect(act('calculate', january)).rejects.toThrow(/Asgari ücret, aylık brüt.*asgari_ucret_brut.*İzinli|İzinli.*asgari_ucret_brut/s)
    const pack = await run<{ added: number; skipped: number }>('load-parameter-pack', {})
    expect(pack.skipped).toBe(0)
    expect(await run('load-parameter-pack', {})).toEqual({ added: 0, skipped: pack.added })
    // Tek engel kaldı: ücret tanımı olmayan personel
    expect((await ask<{ blockers: string[] }>('check-period', { periodId: january })).blockers).toEqual(['İzinli Yılmaz: ücret tanımı yok.'])
    await contract(people['İzinli']!, { amount: '60000' })
    for (const bad of [{ name: 'gv_dilimleri', value: '400000:20; 190000:15; *:40' }, { name: 'sgk_isci_orani', value: 'on dört' }, { name: 'asgari_ucret_brut', value: '1', validFrom: '2026-01-01' }])
      await expect(run('create-parameter', { validFrom: '2028-01-01', ...bad })).rejects.toThrow()
  })

  it('kabul 4: 5 gün ücretsiz izinli personelin SGK günü 25, matrahı gün oranında, eksik gün kodu yazılı', async () => {
    await leave(people['İzinli']!, 'UCRETSIZ', '2026-01-12', '2026-01-16')
    expect(await sheet(january, 'İzinli')).toMatchObject({ source: 'auto', sgkDays: 25, unpaidLeaveDays: 5, missingDayCode: '21', employedDays: 31 })
    await act('calculate', january)
    expect(await slip(january, 'İzinli')).toMatchObject({ days: 25, missingDays: 5, missingDayCode: '21', gross: '50000.00', sgkBase: '50000.00' })
  })

  it('kabul 1: asgari ücretlinin gelir ve damga vergisi istisna sonrası sıfırdır', async () => {
    const s = await slip(january, 'Asgari')
    expect(s).toMatchObject({ gross: '33030.00', tax: '4211.33', taxExemption: '4211.33', stamp: '250.70', stampExemption: '250.70', net: '28075.50', payable: '28075.50', employerCost: '40874.63' })
  })

  it('kabul 2: netten brüte bulunan brüt yeniden netleştirilince hedef nete kuruşu kuruşuna eşittir', async () => {
    const s = await slip(january, 'Net')
    expect(s.payable).toBe('61234.57')
    // Aynı brütle tanımlanan personel aynı neti alır.
    const twin = await hire('İkiz', '2025-01-01')
    await contract(twin, { amount: s.gross })
    await act('reopen', january)
    expect(await ask('list-slips', { periodId: january })).toEqual([])
    await act('calculate', january)
    expect(await slip(january, 'İkiz')).toMatchObject({ gross: s.gross, payable: '61234.57' })
  })

  it('kabul 6: kesinleşen bordro olayı yayımlar ve her personele finansta ödeme talebi açar', async () => {
    await act('approve', january, {}, users.admin)
    const posted = await act('post', january)
    expect(posted.status).toBe('posted')
    const slips = await ask<Slip[]>('list-slips', { periodId: january })
    const requests = await q<PaymentRequest[]>('finance.list-payment-requests', { status: 'open' })
    expect(requests.map((r) => r.amount).sort()).toEqual(slips.map((s) => s.payable).sort())
    const [event] = events<{ month: string; date: string; costCenters: Array<Record<string, string>> }>('payroll.payroll-posted.v1')
    expect(event).toMatchObject({ month: '2026-01', date: '2026-01-31', costCenters: [{ costCenter: 'MM-10', employees: 5 }] })
    const c = Object.fromEntries(Object.entries(event!.costCenters[0]!).map(([k, v]) => [k, Math.round(Number(v) * 100)])) as Record<string, number>
    expect(c.sgkEmployee! + c.unemploymentEmployee! + c.incomeTax! + c.stampTax! + c.deductions! + c.payable!).toBe(c.gross)
    expect(c.gross! + c.sgkEmployer! + c.unemploymentEmployer! - c.incentive!).toBe(c.employerCost)
    expect(JSON.stringify(event)).not.toContain('Yılmaz')
    expect(await ask('get-employee-cost', { employeeId: people.Asgari, period: '2026-01' })).toMatchObject({ employerCost: '40874.63', days: 30 })
  })

  it('ödenen bordro geri alınamaz; ödeme fişi iptal edilince geri alınır ve talepler kapanır', async () => {
    const requests = await q<PaymentRequest[]>('finance.list-payment-requests', { status: 'open' })
    const paid = await cmd<{ cashEntryId: string; paid: number }>('finance.pay-payment-requests', { ids: requests.map((r) => r.id), bankAccountId: bank })
    expect(paid.paid).toBe(5)
    const entry = await q<Doc & { amount: string; type: string }>('finance.get-cash-entry', { id: paid.cashEntryId })
    expect(entry).toMatchObject({ status: 'posted', type: 'out', amount: (await period(january)).netTotal })
    await expect(cmd('finance.pay-payment-requests', { ids: [requests[0]!.id], bankAccountId: bank })).rejects.toThrow(/açık değil/)
    await expect(act('reverse', january, { reverseReason: 'Prim unutuldu' })).rejects.toThrow(/ödeme fişini iptal/)
    expect((await period(january)).status).toBe('posted')
    await cmd('finance.cancel-cash-entry', { id: entry.id, version: entry.version, reason: 'Bordro düzeltilecek' })
    expect((await act('reverse', january, { reverseReason: 'Prim unutuldu' })).status).toBe('calculated')
    expect(await q('finance.list-payment-requests', { status: 'open' })).toEqual([])
    expect(events('payroll.payroll-reversed.v1')).toEqual([expect.objectContaining({ month: '2026-01', reason: 'Prim unutuldu' })])
    await act('reopen', january)
    await finish(january)
    expect(await q('finance.list-payment-requests', { status: 'open' })).toHaveLength(5)
  })

  it('kabul 3: matrahı bir sonraki dilime geçen personelin vergisi o ay iki dilimden hesaplanır', async () => {
    february = (await run<Period>('create-period', { month: '2026-02' })).id
    await act('calculate', february)
    // Ocak 127.500; şubatta 190.000'e kadar %15, kalan 65.000 %20
    expect(await slip(february, 'Yüksek')).toMatchObject({ taxPrior: '127500.00', taxBase: '127500.00', tax: '22375.00' })
    await expect(run('create-period', { month: '2025-12' })).rejects.toThrow()
    await act('reopen', february)
  })

  it('puantaj düzeltmesi gerekçe ister, elle düzeltilen puantaj korunur', async () => {
    const s = await sheet(february, 'Asgari')
    const changed = { ...sheetInput(s), workedDays: s.workedDays - 2, unpaidLeaveDays: 2, missingDayCode: '15' }
    await expect(run('update-timesheet', changed)).rejects.toThrow()
    await expect(run('update-timesheet', { ...changed, unpaidLeaveDays: 1, note: 'Devamsızlık' })).rejects.toThrow()
    expect(await run<Timesheet>('update-timesheet', { ...changed, note: 'Devamsızlık tutanağı' })).toMatchObject({ source: 'manual', sgkDays: 28 })
    expect(await run('fill-timesheets', { periodId: february })).toMatchObject({ kept: 1 })
    expect(await sheet(february, 'Asgari')).toMatchObject({ sgkDays: 28, missingDayCode: '15' })
    // Yalnızca mesai girmek düzeltme sayılmaz.
    const net = await sheet(february, 'İzinli')
    expect(await run<Timesheet>('update-timesheet', { ...sheetInput(net), overtimeHours: '10' })).toMatchObject({ source: 'auto' })
    await run('fill-timesheets', { periodId: february })
    await act('calculate', february)
    // 60.000 / 225 × 10 × 1,5
    expect(await slip(february, 'İzinli')).toMatchObject({ gross: '64000.00' })
    await expect(run('update-timesheet', { ...sheetInput(await sheet(february, 'Asgari')), overtimeHours: '1' })).rejects.toThrow(/açık değil/)
    await act('reopen', february)
  })

  it('avans, icra, nafaka ve ek ödemeler hesaba girer; kalan yalnızca kesinleşince düşer', async () => {
    const id = people['İzinli']!
    await run('create-adjustment', { periodId: february, employeeId: id, itemId: items.PRIM, amount: '10000' })
    const advance = await run('create-advance', { employeeId: id, paidOn: '2026-02-05', amount: '1000', installments: 3 })
    const execution = await run('create-garnishment', { employeeId: id, kind: 'execution', fileNo: '2026/1', office: 'İzmir 1. İcra', receivedOn: '2026-02-01', total: '100000', priority: 1 })
    await run('create-garnishment', { employeeId: id, kind: 'alimony', fileNo: '2026/2', office: 'İzmir 2. İcra', receivedOn: '2026-02-01', monthlyAmount: '5000', priority: 1 })
    await act('calculate', february)
    const s = await slip(february, 'İzinli')
    expect(s.gross).toBe('74000.00')
    const lines = Object.fromEntries((await ask<{ lines: Array<{ code: string; amount: string }> }>('get-slip', { id: s.id })).lines.map((l) => [l.code, l.amount]))
    expect(lines).toMatchObject({ PRIM: '10000.00', NAFAKA: '5000.00', AVANS: '333.34' })
    expect(Math.abs(Number(lines.ICRA) - Number(s.net) / 4)).toBeLessThan(0.01)
    const remaining = async (kind: string, record: Doc) => (await ask<{ remaining: string }>(`get-${kind}`, { id: record.id })).remaining
    expect(await remaining('advance', advance)).toBe('1000.00')
    await act('approve', february, {}, users.admin)
    await act('post', february)
    expect(await remaining('advance', advance)).toBe('666.66')
    expect(Number(await remaining('garnishment', execution))).toBeCloseTo(100000 - Number(lines.ICRA), 2)
    await expect(run('delete-advance', { id: advance.id })).rejects.toThrow(/silinemez/)
    await act('reverse', february, { reverseReason: 'Deneme' })
    expect(await remaining('advance', advance)).toBe('1000.00')
    await act('approve', february, {}, users.admin)
    await act('post', february)
    await expect(act('reverse', january, { reverseReason: 'Sıra' })).rejects.toThrow(/Sonraki dönem/)
  })

  it('kullanılmış ücret tanımı değişmez; yeni ücret ayın birinde başlar', async () => {
    const id = people['Yüksek']!
    const [used] = (await ask<Array<Doc & { employeeId: string }>>('list-contracts')).filter((c) => c.employeeId === id)
    await expect(run('delete-contract', { id: used!.id })).rejects.toThrow(/bordroda kullanılmış/)
    await expect(contract(id, { validFrom: '2026-02-01', amount: '160000' })).rejects.toThrow()
    await expect(contract(id, { validFrom: '2026-03-15', amount: '160000' })).rejects.toThrow()
    await contract(id, { validFrom: '2026-03-01', amount: '160000' })
    await expect(contract(people.Net!, { validFrom: '2026-03-01', isMinimumWage: true, sgkStatus: 'retired', incentiveId: (await ask<Doc[]>('list-incentives'))[0]!.id })).rejects.toThrow()
  })

  it('kabul 5: 4 yıl 3 aylık personelin ihbarı 8 hafta, kıdemi tavandan hesaplanır', async () => {
    const id = await hire('Ayrılan', '2021-12-15')
    await contract(id, { amount: '100000' })
    const employment = (await q<Array<Doc & { employeeId: string }>>('hr.list-employments')).find((e) => e.employeeId === id)!
    const codes = await q<Array<{ id: string; code: string }>>('hr.list-termination-codes')
    const { startDate, departmentId, positionId, contractType, workType, sgkNo, sgkWorkplace } = employment as unknown as Record<string, string>
    const updated = await cmd('hr.update-employment', { id: employment.id, version: employment.version, employeeId: id, startDate, departmentId, positionId, contractType, workType, sgkNo, sgkWorkplace, endDate: '2026-03-14', terminationCodeId: codes[0]!.id, terminationReason: 'Fesih' })
    await cmd('hr.terminate-employment', { id: updated.id, version: updated.version })
    await deliver()
    const draft = (await ask<Array<Termination & { hiredOn: string; lastDay: string; unusedLeaveDays: string }>>('list-terminations')).find((t) => t.employeeId === id)!
    expect(draft).toMatchObject({ status: 'draft', hiredOn: '2021-12-15', lastDay: '2026-03-14' })
    const saved = await run<Termination>('update-termination', { id: draft.id, version: draft.version, employeeId: id, hiredOn: draft.hiredOn, lastDay: draft.lastDay, monthlyWage: '100000', severanceDue: true, noticeDue: true, unusedLeaveDays: '10' })
    // 4 yıl 90 gün; 64.948,77 tavan
    expect(saved).toMatchObject({ noticeWeeks: 8, severance: (Math.round((6494877 * (4 * 365 + 90)) / 365) / 100).toFixed(2), noticePay: '186666.67', leavePay: '33333.33' })
    const approved = await run<Termination>('approve-termination', { id: saved.id, version: saved.version })
    expect(approved.status).toBe('approved')
    expect(events('payroll.termination-calculated.v1')).toEqual([expect.objectContaining({ employeeId: id, net: approved.net })])
    // Aynı ayın bordrosu, çıkışta kesilen verginin matrahından devam eder.
    const march = (await run<Period>('create-period', { month: '2026-03' })).id
    await act('calculate', march)
    expect(await slip(march, 'Ayrılan')).toMatchObject({ days: 14, endedOn: '2026-03-14', taxPrior: approved.taxBase })
    const kidem = await ask<{ rows: string[][] }>('get-report', { kind: 'kidem', periodId: march })
    expect(kidem.rows.map((r) => r[1])).not.toContain('Ayrılan Yılmaz')
  })

  it('raporlar dönemle tutar; banka dosyası IBAN ister ve görüntülemeyi kayda geçirir', async () => {
    const slips = await ask<Slip[]>('list-slips', { periodId: february })
    for (const kind of ['icmal', 'maliyet', 'aphb', 'muhsgk', 'tesvik', 'odeme', 'yillik', 'kidem']) {
      const r = await ask<{ columns: unknown[]; rows: string[][]; totals: string[] }>('get-report', { kind, periodId: february })
      for (const row of r.rows) expect(row).toHaveLength(r.columns.length)
      if (kind === 'icmal') expect(r.totals.at(-2)).toBe((await period(february)).netTotal)
      if (kind === 'aphb') expect(r.rows).toHaveLength(slips.length)
    }
    await expect(run('prepare-bank-file', { periodId: february })).rejects.toThrow(/IBAN kaydı olmayan/)
    for (const s of slips) await cmd('hr.update-employee-identity', { employeeId: s.employeeId, version: 0, iban: IBAN })
    const page = await web.get(`/payroll/reports/payments?period=${february}`)
    expect(page.status).toBe(200)
    expect(page.text).not.toContain(IBAN)
    const file = await web.post('/payroll/reports/bank-file', { period: february })
    expect(file.status).toBe(200)
    expect(file.text.match(new RegExp(IBAN, 'g'))).toHaveLength(slips.length)
  })

  it('ekranlar açılır; hr izinleri eksik kullanıcı eksik personelle bordro hesaplayamaz', async () => {
    const s = await slip(february, 'İzinli')
    for (const path of ['workspace', 'settings', 'periods', `periods/${february}`, `periods/${february}/slips`, `slips/${s.id}`, 'reports', `reports?kind=aphb&period=${february}`, 'parameters', 'items', 'incentives', 'contracts', 'contracts/new', 'timesheets', 'adjustments', 'advances', 'garnishments', 'terminations', 'terminations/new']) {
      const page = await web.get(`/payroll/${path}`)
      expect(page.status, path).toBe(200)
    }
    expect((await web.get(`/payroll/slips/${s.id}`)).text).toContain('Ücret hesap pusulası')
    expect((await web.get(`/payroll/reports/export?kind=icmal&period=${february}`)).headers.get('content-type')).toContain('text/csv')
    const requests = await web.get('/finance/payment-requests')
    expect(requests.text).toContain('Seçilenleri öde')

    const clerk = await account('memur', ['payroll.workspace.read', 'payroll.period.read', 'payroll.period.create', 'payroll.period.calculate', 'hr.employee.read', 'hr.leave-request.read'])
    expect((await clerk.get(`/payroll/periods/${february}`)).status).toBe(200)
    expect((await clerk.get('/payroll/contracts')).status).toBe(403)
    expect((await clerk.get('/payroll/reports')).status).toBe(403)
    await expect(run('create-period', { month: '2026-04' }, users.memur)).rejects.toThrow(/hr.employee.read-all/)
    const manager = await account('mudur', ['hr.workspace.read', 'hr.employee.read', 'hr.employee.read-all'])
    expect((await manager.get('/payroll/workspace')).status).toBe(403)
    expect((await manager.get(`/hr/employees/${people.Asgari}`)).text).not.toContain('Ücret bilgisi')
  })
})
