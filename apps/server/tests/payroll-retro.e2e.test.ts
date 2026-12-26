/** Fark bordrosu ve kıdem karşılığı (ADR-0052): hesap, bordroya geçiş, ek prim listesi, muhasebe fişi, geri alma. */
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
interface Doc {
  id: string
  version: number
  number: string
  status: string
}
interface Run extends Doc {
  toMonth: string
  skipped: string
  grossTotal: string
  people: Array<{ employeeId: string; oldWage: string; newWage: string; gross: string; lines: Array<{ month: string; gross: string; sgkBase: string; sgkEmployee: string }> }>
}
interface Provision extends Doc {
  total: string
  previousTotal: string
  change: string
  changes: Array<{ costCenter: string; change: string }>
  lines: Array<{ employeeId: string; years: number; liability: string; provision: string }>
}
interface Entry {
  status: string
  date: string
  totalDebit: string
  totalCredit: string
  reversalOf: unknown
  lines: Array<{ accountCode: string; debit: string; credit: string }>
}

describe('Fark bordrosu ve kıdem karşılığı', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  const people: Record<string, string> = {}
  const periods: Record<string, string> = {}

  const cmd = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`${name}.v1`, input, companyId, user)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(`${name}.v1`, input, companyId)
  const settle = async () => {
    for (let i = 0; i < 3; i++) await harness.drainOutbox()
  }
  const act = async (name: string, month: string, over: Record<string, unknown> = {}, user?: string) => {
    const { version } = await q<Doc>('payroll.get-period', { id: periods[month] })
    return cmd(`payroll.${name}-period`, { id: periods[month], version, ...over }, user)
  }
  const open = async (month: string) => (periods[month] = (await cmd('payroll.create-period', { month })).id)
  const finish = async (month: string) => {
    await act('calculate', month)
    await act('approve', month, {}, admin)
    await act('post', month)
    await settle()
  }
  const slip = async (month: string, name: string) => (await q<Array<Record<string, string>>>('payroll.list-slips', { periodId: periods[month] })).find((s) => s.employeeId === people[name])!
  const contract = (name: string, over: Record<string, unknown>) => cmd('payroll.create-contract', { employeeId: people[name], validFrom: '2026-01-01', isMinimumWage: false, wageType: 'gross', wagePeriod: 'monthly', sgkStatus: 'normal', ...over })
  const entries = (type: string, id: string) => q<Entry[]>('accounting.get-entries-by-source', { module: 'payroll', type, id })
  const by = (e: Entry) => e.lines.map((l) => `${l.accountCode} ${Number(l.debit) ? 'B' : 'A'} ${Number(l.debit) ? l.debit : l.credit}`).sort()

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'hr', 'payroll', 'accounting'], env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` } })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    admin = (await q<Doc[]>('base.list-users'))[0]!.id
    for (const name of ['termination-codes', 'leave-types', 'holidays']) await cmd(`hr.load-default-${name}`, {})
    await cmd('payroll.load-default-items', {})
    await cmd('payroll.load-parameter-pack', {})
    await cmd('accounting.open-fiscal-year', { year: 2026, costSet: '7A' })
    const departmentId = (await cmd('hr.create-department', { code: 'OPR', name: 'Operasyon' })).id
    const positionId = (await cmd('hr.create-position', { code: 'UZM', name: 'Uzman' })).id
    for (const [name, startDate] of [['Brüt', '2024-01-01'], ['Tavan', '2025-06-01'], ['Asgari', '2025-01-01'], ['Net', '2025-01-01']] as const) {
      const e = await cmd('hr.create-employee', { firstName: name, lastName: 'Yılmaz', birthDate: '1990-05-01' })
      const draft = await cmd('hr.create-employment', { employeeId: e.id, startDate, departmentId, positionId, contractType: 'indefinite', workType: 'full', sgkNo: '123', sgkWorkplace: '1' })
      await cmd('hr.start-employment', { id: draft.id, version: draft.version })
      people[name] = e.id
    }
    await settle()
    await contract('Brüt', { amount: '100000' })
    await contract('Tavan', { amount: '280000' })
    await contract('Asgari', { isMinimumWage: true })
    await contract('Net', { wageType: 'net', amount: '60000' })
    for (const month of ['2026-01', '2026-02']) {
      await open(month)
      await finish(month)
    }
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 240_000)
  afterAll(() => harness?.close())

  let run: Run
  const get = async () => (run = await q<Run>('payroll.get-retro-run', { id: run.id }))
  const step = (name: string, over: Record<string, unknown> = {}) => cmd<Run>(`payroll.${name}-retro-run`, { id: run.id, version: run.version, ...over })

  it('kesinleşmiş ayların farkı kişi kişi ve ay ay hesaplanır; asgari ve net ücretli gerekçesiyle dışarıda kalır', async () => {
    await expect(cmd('payroll.create-retro-run', { fromMonth: '2026-03', percent: '10', reason: 'Zam' })).rejects.toThrow()
    run = await cmd<Run>('payroll.create-retro-run', { fromMonth: '2026-01', percent: '10', reason: 'Toplu iş sözleşmesi' })
    expect(run).toMatchObject({ toMonth: '2026-02', grossTotal: '76000.00', status: 'draft' })
    expect(run.skipped).toContain('Asgari Yılmaz (asgari ücretli)')
    expect(run.skipped).toContain('Net Yılmaz (net ücretli)')
    const of = (name: string) => run.people.find((p) => p.employeeId === people[name])!
    expect(of('Brüt')).toMatchObject({ oldWage: '100000.00', newWage: '110000.00', gross: '20000.00', lines: [{ month: '2026-01', gross: '10000.00', sgkBase: '10000.00', sgkEmployee: '1400.00' }, { month: '2026-02' }] })
    // Tavan 297.270; ayda 17.270 boşluk var
    expect(of('Tavan').lines[0]).toMatchObject({ gross: '28000.00', sgkBase: '17270.00' })
    await expect(step('update', { reason: 'x', wages: [{ employeeId: people.Brüt, newWage: '90000' }] })).rejects.toThrow()
    run = await step('update', { reason: 'Toplu iş sözleşmesi', wages: [{ employeeId: people.Brüt, newWage: '120000' }] })
    expect(run.grossTotal).toBe('96000.00')
  })

  it('onaylanan fark açık dönemin bordrosuna ayrı satır olarak girer; fiş tutar', async () => {
    await expect(step('approve')).rejects.toThrow(/önce o dönemi açın/)
    await contract('Brüt', { validFrom: '2026-03-01', amount: '120000' })
    await open('2026-03')
    run = await step('approve')
    expect(run.status).toBe('approved')
    const { version } = await q<Doc>('payroll.get-period', { id: periods['2026-03'] })
    await expect(cmd('payroll.delete-period', { id: periods['2026-03'], version })).rejects.toThrow(/fark bordrosu/)
    await expect(act('reverse', '2026-02', { reverseReason: 'Düzeltme' })).rejects.toThrow(/ücret farkı/)
    await act('calculate', '2026-03')
    await expect(step('reopen')).rejects.toThrow(/girişlere geri/)
    expect(await slip('2026-03', 'Brüt')).toMatchObject({ gross: '160000.00', sgkBase: '120000.00', sgkEmployee: '22400.00', unemploymentEmployee: '1600.00' })
    const detail = await q<{ lines: Array<{ code: string; amount: string }> }>('payroll.get-slip', { id: (await slip('2026-03', 'Brüt')).id })
    expect(detail.lines.find((l) => l.code === 'FARK')).toMatchObject({ amount: '40000.00' })
    await act('approve', '2026-03', {}, admin)
    await act('post', '2026-03')
    await settle()
    const [entry] = await entries('payroll_period', periods['2026-03']!)
    expect(entry).toMatchObject({ status: 'posted', totalDebit: entry!.totalCredit })
    const report = await q<{ columns: unknown[]; rows: string[][]; totals: string[] }>('payroll.get-report', { kind: 'fark', periodId: periods['2026-03'] })
    expect(report.rows).toHaveLength(4)
    expect(report.totals.slice(6, 8)).toEqual(['96000.00', '74540.00'])
  })

  it('verilmiş fark sonraki fark bordrosunda düşülür', async () => {
    const second = await cmd<Run>('payroll.create-retro-run', { fromMonth: '2026-01', percent: '30', reason: 'Düzeltme' })
    const own = second.people.find((p) => p.employeeId === people.Brüt)!
    // Ocak ve şubat 130.000 − 100.000 − 20.000; mart 120.000 → 130.000
    expect(own.lines.map((l) => l.gross)).toEqual(['10000.00', '10000.00', '10000.00'])
    await cmd('payroll.delete-retro-run', { id: second.id })
  })

  it('kıdem karşılığı 472 hesabına ayrılır; sonraki ay yalnızca farkı yazar ve sırayla geri alınır', async () => {
    let first = await cmd<Provision>('payroll.create-severance-provision', { month: '2026-02', leaverRate: '10' })
    const own = first.lines.find((l) => l.employeeId === people.Brüt)!
    // 2 yıl 59 gün, 64.948,77 tavan
    const liability = Math.round((6494877 * (2 * 365 + 59)) / 365)
    expect(own).toMatchObject({ years: 2, liability: (liability / 100).toFixed(2) })
    expect(first.lines.find((l) => l.employeeId === people.Tavan)).toMatchObject({ years: 0, provision: '0.00' })
    first = await cmd<Provision>('payroll.post-severance-provision', { id: first.id, version: first.version })
    await settle()
    const [entry] = await entries('severance_provision', first.id)
    expect(entry!.date).toBe('2026-02-28')
    expect(by(entry!)).toEqual([`472 A ${first.total}`, `770 B ${first.total}`])

    let next = await cmd<Provision>('payroll.create-severance-provision', { month: '2026-03', leaverRate: '60' })
    next = await cmd<Provision>('payroll.post-severance-provision', { id: next.id, version: next.version })
    expect(next.previousTotal).toBe(first.total)
    await settle()
    const less = next.change.replace('-', '')
    expect(by((await entries('severance_provision', next.id))[0]!)).toEqual([`472 B ${less}`, `770 A ${less}`])
    expect((await web.get(`/payroll/severance-provisions/${next.id}`)).text).toContain('data-panel="accounting.severance-provision-entries"')

    await expect(cmd('payroll.reverse-severance-provision', { id: first.id, version: first.version, reason: 'Yanlış' })).rejects.toThrow(/önce onu geri alın/)
    next = await cmd<Provision>('payroll.reverse-severance-provision', { id: next.id, version: next.version, reason: 'Oran yanlış' })
    await settle()
    expect((await entries('severance_provision', next.id)).some((e) => e.reversalOf)).toBe(true)
    first = await cmd<Provision>('payroll.reverse-severance-provision', { id: first.id, version: first.version, reason: 'Oran yanlış' })
    await cmd('payroll.delete-severance-provision', { id: first.id })
    next = await cmd<Provision>('payroll.update-severance-provision', { id: next.id, version: (await q<Doc>('payroll.get-severance-provision', { id: next.id })).version, leaverRate: '0' })
    expect(next).toMatchObject({ previousTotal: '0.00', change: next.total })
  })

  it('ekranlar açılır ve form hatayı alanında gösterir', async () => {
    await get()
    for (const path of ['retro-runs', 'retro-runs/new', `retro-runs/${run.id}`, 'severance-provisions', 'severance-provisions/new', `reports?kind=fark&period=${periods['2026-03']}`, `reports?kind=kidem&period=${periods['2026-03']}`]) expect((await web.get(`/payroll/${path}`)).status, path).toBe(200)
    const bad = await web.post('/payroll/retro-runs', { fromMonth: '2026-13', percent: '10', reason: 'x' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('YYYY-AA')
    expect((await web.post('/payroll/severance-provisions', { month: '2026-04', leaverRate: '5' })).status).toBeLessThan(400)
  })
})
