/** Bordronun ayın işi: sürekli ödemeler, toplu giriş ve ücret, karşılaştırma, kesinti ödemeleri, pusula dağıtımı (ADR-0085). */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { localDate } from '@atlas/sdk'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const PASSWORD = 'Guclu-Anahtar-12'
interface Doc {
  id: string
  version: number
  number: string
  status: string
}
interface Slip extends Doc {
  employeeId: string
  gross: string
  payable: string
  deductions: string
}
interface Entries {
  isOpen: boolean
  rows: Array<{ timesheetId: string; version: number; employeeId: string; name: string; sgkDays: number; workedDays: number; unpaidLeaveDays: number; missingDayCode: string; overtimeHours: string; items: Array<{ name: string; amount: string; isRecurring: boolean }> }>
}
interface Step {
  key: string
  state: string
  detail: string
  href: string
}
interface Preview {
  problem: string
  problemCount: number
  changeCount: number
  ignored: string[]
  rows: Array<{ name: string; problem: string; changes: string[] }>
}
const today = localDate(new Date())
const shift = (by: number) => new Date(Date.parse(today) + by * 86_400_000).toISOString().slice(0, 10)

/** Bütün sayfayı dökmeden yalnızca bulunamayan metni söyler. */
const shows = (html: string, text: string) => expect(html.includes(text) ? '' : `${text} sayfada yok`).toBe('')

describe('Bordro · ayın işi', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  let bank: string
  let january: string
  let february: string
  let items: Record<string, string>
  const people: Record<string, string> = {}

  const cmd = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`${name}.v1`, input, companyId, user)
  const q = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`${name}.v1`, input, companyId, user)
  const run = <T = Doc>(name: string, input: unknown, user?: string) => cmd<T>(`payroll.${name}`, input, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => q<T>(`payroll.${name}`, input, user)
  const db = <T>(sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile, { readonly: true })
    try {
      return file.prepare(sql).all(...args) as T[]
    } finally {
      file.close()
    }
  }
  const deliver = async () => {
    for (let i = 0; i < 3; i++) await harness.drainOutbox()
  }
  const hire = async (name: string, email = '') => {
    const e = await cmd('hr.create-employee', { firstName: name, lastName: 'Yılmaz', birthDate: '1990-05-01', ...(email ? { email } : {}) })
    const draft = await cmd('hr.create-employment', { employeeId: e.id, startDate: '2025-01-01', departmentId: department, positionId: position, contractType: 'indefinite', workType: 'full', sgkNo: '123', sgkWorkplace: '1' })
    await cmd('hr.start-employment', { id: draft.id, version: draft.version })
    people[name] = e.id
  }
  let department: string
  let position: string
  const period = (id: string) => ask<Doc>('get-period', { id })
  const act = async (name: string, id: string, over: Record<string, unknown> = {}, user?: string) => run(`${name}-period`, { id, version: (await period(id)).version, ...over }, user)
  const post = async (id: string) => {
    await act('approve', id, {}, admin)
    const done = await act('post', id, {}, admin)
    await deliver()
    return done
  }
  const slips = (periodId: string) => ask<Slip[]>('list-slips', { periodId })
  const slip = async (periodId: string, name: string) => (await slips(periodId)).find((s) => s.employeeId === people[name])!
  const entries = async (periodId: string, name: string) => (await ask<Entries>('get-period-entries', { periodId })).rows.find((r) => r.employeeId === people[name])!
  const steps = async (periodId: string) => Object.fromEntries((await ask<Step[]>('get-period-journey', { periodId })).map((s) => [s.key, s]))

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'accounting', 'hr', 'payroll'], env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}`, ATLAS_MAIL_TRANSPORT: 'log' } })
    ;({ companyId, userId: admin } = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: 'admin@acme.test', password: PASSWORD } }))
    for (const name of ['leave-types', 'termination-codes']) await cmd(`hr.load-default-${name}`, {})
    department = (await cmd('hr.create-department', { code: 'OPR', name: 'Operasyon' })).id
    position = (await cmd('hr.create-position', { code: 'UZM', name: 'Uzman' })).id
    await run('load-default-items', {})
    await run('load-parameter-pack', {})
    items = Object.fromEntries((await ask<Array<{ id: string; code: string }>>('list-items')).map((i) => [i.code, i.id]))
    bank = (await cmd('finance.create-bank-account', { code: 'BNK', name: 'Vadesiz', type: 'current', currencyCode: 'TRY', openingBalance: '5000000' })).id
    await hire('Ayşe')
    await hire('Mehmet', 'mehmet@ornek.test')
    await hire('Fatma')
    web = harness.client()
    await web.login('admin@acme.test', PASSWORD)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('iş listesi ücreti tanımsız personeli söyler; ücret listesi tek seferde aktarılır', async () => {
    const agenda = await ask<{ todos: Array<{ title: string; href: string }> }>('get-agenda')
    expect(agenda.todos).toContainEqual(expect.objectContaining({ title: '3 kişinin ücreti tanımlı değil', href: '/payroll/contracts/import' }))
    const good = 'Ad Soyad\tÜcret\tTür\tGeçerlilik\tDevreden Matrah\tBES\nAyşe Yılmaz\t60.000,00\tBrüt\t01.01.2026\t\t3\nMEHMET YILMAZ\tasgari\t\t01.01.2026\t\t\nFatma Yılmaz\t35000\tBrüt\t01.01.2026\t12.500\t\n'
    const bad = await ask<Preview>('preview-wage-import', { content: good.replace('35000', 'çok').replace('MEHMET YILMAZ', 'Yok Kimse'), validFrom: '2026-01-01' })
    expect(bad.problemCount).toBe(2)
    await expect(run('import-wages', { content: good.replace('35000', 'çok'), validFrom: '2026-01-01' })).rejects.toThrow(/1 satırda/)
    expect(await ask('list-contracts')).toEqual([])
    const page = await web.post('/payroll/contracts/import', { content: good, validFrom: '2026-01-01', intent: 'preview' })
    shows(page.text, '60.000,00')
    expect((await web.post('/payroll/contracts/import', { content: good, validFrom: '2026-01-01', intent: 'import' })).headers.get('location')).toContain('imported=3')
    const all = await ask<Array<Record<string, unknown>>>('list-contracts')
    expect(all.find((c) => c.employeeId === people['Ayşe'])).toMatchObject({ amount: '60000.00', wageType: 'gross', besRate: '3.00', isMinimumWage: false })
    expect(all.find((c) => c.employeeId === people.Mehmet)).toMatchObject({ isMinimumWage: true, amount: null })
    expect(all.find((c) => c.employeeId === people.Fatma)).toMatchObject({ openingTaxBase: '12500.00' })
  })

  it('sürekli ödeme ve kesinti bordroya kendiliğinden girer', async () => {
    const add = (over: Record<string, unknown>) => run<{ added: number; skipped: string[] }>('add-recurring-items', { employeeIds: [people['Ayşe'], people.Mehmet], basis: 'days', fromMonth: '2026-01', amount: '3000', itemId: items.YOL ?? items.PRIM, ...over })
    expect(await add({})).toEqual({ added: 2, skipped: [] })
    expect(await add({ employeeIds: [people['Ayşe'], people.Fatma] })).toMatchObject({ added: 1, skipped: [expect.stringContaining('Ayşe Yılmaz')] })
    await expect(add({ itemId: items.PRIM, toMonth: '2025-12' })).rejects.toThrow()
    january = (await run('create-period', { month: '2026-01' })).id
    expect((await entries(january, 'Ayşe')).items).toEqual([expect.objectContaining({ amount: '3000.00', isRecurring: true })])
    shows((await web.get('/payroll/recurring-items')).text, 'Fatma Yılmaz')
  })

  it('ay girişleri tek tablodan kaydedilir; reddedilen satır hiçbirini yazdırmaz', async () => {
    const [a, f] = [await entries(january, 'Ayşe'), await entries(january, 'Fatma')]
    const row = (r: typeof a, over: Record<string, string>) => Object.fromEntries(Object.entries({ version: String(r.version), unpaidLeaveDays: '', sickDays: '', missingDayCode: '', overtimeHours: '', excessHours: '', holidayWorkDays: '', note: '', ...over }).map(([k, v]) => [`${k}_${r.timesheetId}`, v]))
    const url = `/payroll/periods/${january}/entries`
    shows((await web.get(url)).text, `name="overtimeHours_${a.timesheetId}"`)
    const bad = await web.post(url, { ...row(a, { overtimeHours: '10,5' }), ...row(f, { unpaidLeaveDays: '5' }) })
    expect(bad.status).toBe(422)
    shows(bad.text, 'Fatma Yılmaz: günler elle değişince gerekçe zorunlu')
    shows(bad.text, 'value="10,5"')
    expect((await entries(january, 'Ayşe')).overtimeHours).toBe('')
    const ok = await web.post(url, { ...row(a, { overtimeHours: '10,5' }), ...row(f, { unpaidLeaveDays: '5', note: 'Şehir dışındaydı' }) })
    expect(ok.headers.get('location')).toContain('saved=2')
    expect(await entries(january, 'Fatma')).toMatchObject({ unpaidLeaveDays: 5, missingDayCode: '21', sgkDays: 25, workedDays: f.workedDays - 5, items: [{ amount: '2500.00' }] })
    // Aynı form yeniden gönderilirse yazılacak bir şey yoktur
    const again = await entries(january, 'Ayşe')
    expect(await run('save-period-entries', { periodId: january, rows: [{ timesheetId: again.timesheetId, version: again.version, unpaidLeaveDays: 0, sickDays: 0, overtimeHours: '10.5' }] })).toEqual({ changed: 0 })
  })

  it('girişler Excel’den aktarılır: aynı tür değişir, boş hücreye dokunulmaz, sıfır siler', async () => {
    const load = async (content: string) => {
      const preview = await ask<Preview>('preview-entry-import', { periodId: january, content })
      expect(preview).toMatchObject({ problem: '', problemCount: 0 })
      return { preview, done: await run<{ people: number }>('import-entries', { periodId: january, content }) }
    }
    const first = await load('Ad Soyad\tPrim\tFazla Mesai\tRenk\nAyşe Yılmaz\t5.000,00\t\tmavi\nMehmet Yılmaz\t\t4\t\n')
    expect(first).toMatchObject({ preview: { ignored: ['Renk'], changeCount: 2 }, done: { people: 2 } })
    expect(await entries(january, 'Ayşe')).toMatchObject({ overtimeHours: '10.5' })
    const second = await load('Ad Soyad\tPrim\tFazla Mesai\nAyşe Yılmaz\t6000\t\nMehmet Yılmaz\t\t0\n')
    expect(second.preview.rows[0]!.changes).toEqual([expect.stringContaining('önceki 5.000,00')])
    expect((await entries(january, 'Ayşe')).items.filter((i) => !i.isRecurring)).toEqual([expect.objectContaining({ amount: '6000.00' })])
    expect(Number((await entries(january, 'Mehmet')).overtimeHours || 0)).toBe(0)
    expect(await ask<Preview>('preview-entry-import', { periodId: january, content: 'Ad Soyad\tPrim\nAyşe Yılmaz\t-5\nKimse\t1' })).toMatchObject({ problemCount: 2 })
  })

  it('kesinleşince icra dosya dosya, BES toplamı emeklilik şirketine ödeme talebi olur; muhasebede borcu kapatır', async () => {
    const s = await ask<Record<string, unknown>>('get-settings')
    await web.post('/payroll/settings', { version: String(s.version), dayBasis: 'fixed', monthlyHours: '225', paymentDay: '0', responsibleUserId: admin, pensionProvider: 'Örnek Emeklilik A.Ş.' })
    expect(await ask('get-settings')).toMatchObject({ responsibleUserId: admin, pensionProvider: 'Örnek Emeklilik A.Ş.' })
    await run('create-garnishment', { employeeId: people.Fatma, kind: 'execution', fileNo: '2026/41', office: 'Ankara 3. İcra Dairesi', receivedOn: '2026-01-05', total: '90000', priority: 1, isActive: true })
    await act('calculate', january)
    expect(await steps(january)).toMatchObject({ entries: { state: 'done' }, calculate: { state: 'done' }, approve: { state: 'todo' }, iban: { state: 'todo' } })
    await post(january)
    const requests = await q<Array<{ id: string; payeeName: string; amount: string; sourceType: string }>>('finance.list-payment-requests', { status: 'open' })
    const garnishment = requests.find((r) => r.sourceType === 'payroll.garnishment')!
    const pension = requests.find((r) => r.sourceType === 'payroll.pension')!
    expect(garnishment.payeeName).toBe('Ankara 3. İcra Dairesi')
    expect(pension.payeeName).toBe('Örnek Emeklilik A.Ş.')
    const report = await ask<{ rows: string[][] }>('get-report', { kind: 'kesinti', periodId: january })
    expect(report.rows).toContainEqual(expect.arrayContaining(['Ankara 3. İcra Dairesi', '2026/41', garnishment.amount]))
    expect(await steps(january)).toMatchObject({ pay: { state: 'late' }, deductions: { state: 'late' }, slips: { state: 'todo' } })

    // Geri alınca talepler kalkar, yeniden kesinleşince açılır
    await act('reverse', january, { reverseReason: 'Deneme' }, admin)
    expect((await q<Array<{ sourceType: string }>>('finance.list-payment-requests', { status: 'open' })).filter((r) => r.sourceType.startsWith('payroll.'))).toEqual([])
    const back = await period(january)
    if (back.status === 'approved') await act('post', january, {}, admin)
    else await post(january)
    await deliver()
    const open = await q<Array<{ id: string }>>('finance.list-payment-requests', { status: 'open' })
    await cmd('finance.pay-payment-requests', { ids: open.map((r) => r.id), bankAccountId: bank })
    await deliver()
    expect(await steps(january)).toMatchObject({ pay: { state: 'done' } })
    expect((await steps(january)).deductions).toBeUndefined()
  })

  it('pusula dağıtılmadan görünmez; hesabı olan bildirim, olmayan PDF alır; herkes yalnızca kendisininkini açar', async () => {
    const role = await cmd('base.create-role', { name: 'Çalışan', permissions: ['hr.self-service.use', 'payroll.workspace.read', 'payroll.my-slip.read'] })
    const user = await cmd('base.create-user', { name: 'Ayşe', email: 'ayse@acme.test', password: PASSWORD })
    await cmd('base.set-user-roles', { userId: user.id, roleIds: [role.id] })
    const e = await q<Doc & Record<string, unknown>>('hr.get-employee', { id: people['Ayşe'] })
    await cmd('hr.update-employee', { id: e.id, version: e.version, firstName: 'Ayşe', lastName: 'Yılmaz', birthDate: '1990-05-01', userId: user.id })
    const me = harness.client()
    await me.login('ayse@acme.test', PASSWORD)
    const mine = await slip(january, 'Ayşe')
    expect((await me.get('/payroll/workspace')).headers.get('location')).toContain('/payroll/my-slips')
    shows((await me.get('/payroll/my-slips')).text, 'Henüz pusula yok')
    expect((await me.get(`/payroll/my-slips/${mine.id}`)).status).toBe(404)

    const d = await ask<{ rows: Array<{ employeeName: string; channel: string }> }>('get-slip-delivery', { periodId: january })
    expect(Object.fromEntries(d.rows.map((r) => [r.employeeName.split(' ')[0], r.channel]))).toEqual({ Ayşe: 'account', Mehmet: 'email', Fatma: 'print' })
    const send = async () => run<Record<string, number>>('send-slips', { periodId: january, version: (await period(january)).version, email: true })
    expect(await send()).toEqual({ notified: 1, emailed: 1, printed: 1 })
    await expect(send()).rejects.toThrow('Gönderilecek yeni pusula yok')
    const other = await slip(january, 'Mehmet')
    expect(db('SELECT count(*) AS n FROM core_messages WHERE resource_id = ?', other.id)).toEqual([{ n: 1 }])
    shows((await me.get('/payroll/my-slips')).text, '01.2026')
    const open = await me.get(`/payroll/my-slips/${mine.id}`)
    expect(open.status).toBe(200)
    shows(open.text, 'Ayşe Yılmaz')
    expect((await me.get(`/payroll/my-slips/${other.id}`)).status).toBe(404)
    expect((await me.get(`/payroll/slips/${mine.id}`)).status).toBe(403)
    const page = (await web.get(`/payroll/periods/${january}/delivery`)).text
    shows(page, 'açtı')
    shows(page, 'mehmet@ornek.test')
    expect(await steps(january)).toMatchObject({ slips: { state: 'done' } })
  })

  it('toplu zam yeni tanım açar; bordrosu hesaplanmış ay ve asgari ücretli dışarıda kalır', async () => {
    const rule = { month: '2026-02', method: 'percent', value: '10', roundTo: 100, raiseToMinimum: true }
    const p = await ask<{ minimumWagers: number; rows: Array<{ name: string; employeeId: string; oldAmount: string; newAmount: string; problem: string }> }>('preview-wage-raise', rule)
    expect(p.minimumWagers).toBe(1)
    expect(p.rows.map((r) => [r.name, r.newAmount, r.problem])).toEqual([['Ayşe Yılmaz', '66000.00', ''], ['Fatma Yılmaz', '38500.00', '']])
    expect((await ask<typeof p>('preview-wage-raise', { ...rule, month: '2026-01' })).rows[0]!.problem).toContain('fark bordrosuyla')
    await expect(run('apply-wage-raise', { month: '2026-01', rows: [{ employeeId: people['Ayşe'], amount: '66000' }] })).rejects.toThrow(/Ayşe Yılmaz/)
    const form = { month: '2026-02', method: 'percent', value: '10', roundTo: '100', raiseToMinimum: 'true' }
    shows((await web.post('/payroll/contracts/raise', { ...form, intent: 'preview' })).text, 'value="66000,00"')
    const done = await web.post('/payroll/contracts/raise', { ...form, intent: 'apply', 'employeeIds[]': [people['Ayşe']!], [`amount_${people['Ayşe']}`]: '67000' })
    expect(done.headers.get('location')).toContain('raised=1')
    const own = (await ask<Array<Record<string, unknown>>>('list-contracts')).filter((c) => c.employeeId === people['Ayşe'])
    expect(own).toHaveLength(2)
    expect(own.find((c) => c.validFrom === '2026-02-01')).toMatchObject({ amount: '67000.00', besRate: '3.00', openingTaxBase: null })
  })

  it('geçen ayla karşılaştırma farkın nedenini yazar; nedeni olmayan ve sıfır ödeme işaretlenir', async () => {
    february = (await run('create-period', { month: '2026-02' })).id
    await act('calculate', february)
    const r = await ask<{ previousMonth: string; rows: Array<{ employeeName: string; reasons: string[]; needsLook: boolean }> }>('get-period-review', { periodId: february })
    expect(r.previousMonth).toBe('2026-01')
    const of = (name: string) => r.rows.find((x) => x.employeeName.startsWith(name))!
    expect(of('Ayşe').reasons).toEqual(expect.arrayContaining(['Ücreti değişti', 'Prim bu ay yok', 'Fazla mesai bu ay yok']))
    expect(of('Fatma').reasons).toContain('Ücret günü 25 yerine 30')
    expect(r.rows.some((x) => x.needsLook)).toBe(false)
    shows((await web.get(`/payroll/periods/${february}/review`)).text, 'Ücreti değişti')
  })

  it('bordroda kullanılan sürekli ödemenin tutarı değişmez, yalnızca bitirilir', async () => {
    const all = await ask<Array<{ id: string; version: number; employeeId: string; isUsed: boolean; amount: string }>>('list-recurring-items')
    const own = all.find((x) => x.employeeId === people['Ayşe'])!
    expect(own.isUsed).toBe(true)
    await expect(run('delete-recurring-item', { id: own.id })).rejects.toThrow()
    await expect(run('update-recurring-item', { id: own.id, version: own.version, amount: '4000' })).rejects.toThrow()
    await expect(run('update-recurring-item', { id: own.id, version: own.version, amount: own.amount, toMonth: '2026-01' })).rejects.toThrow()
    expect((await web.post(`/payroll/recurring-items/${own.id}`, { version: String(own.version), amount: '3000', toMonth: '2026-02', note: 'Servise geçti' })).status).toBe(303)
  })

  it('hesaplayıcı yıl sonuna kadar netin düşüşünü gösterir ve kayıt açmaz', async () => {
    const before = (await ask<unknown[]>('list-contracts')).length
    const rows = await ask<Array<{ month: string; gross: string; net: string; employerCost: string }>>('simulate-wage', { month: '2026-01', wageType: 'gross', amount: '100000', sgkStatus: 'normal' })
    expect(rows).toHaveLength(12)
    expect(Number(rows[11]!.net)).toBeLessThan(Number(rows[0]!.net))
    const net = await ask<Array<{ net: string }>>('simulate-wage', { month: '2026-06', wageType: 'net', amount: '60000', sgkStatus: 'normal', openingTaxBase: '250000' })
    expect(net.map((r) => r.net)).toEqual(Array(7).fill('60000.00'))
    shows((await web.get('/payroll/calculator?month=2026-01&wageType=gross&amount=100000&sgkStatus=normal')).text, '12.2026')
    expect((await ask<unknown[]>('list-contracts')).length).toBe(before)
  })

  it('sabah işi ödeme gününü ve süresi dolan parametreyi sorumluya bildirir', async () => {
    await act('reopen', february)
    const p = await period(february)
    await run('update-period', { id: february, version: p.version, month: '2026-02', paymentDate: today })
    await run('create-parameter', { name: 'yemek_istisna_sgk', value: '300', validFrom: '2026-01-01', validTo: shift(7) })
    await run('send-reminders', {})
    const rows = db<{ kind: string; title: string }>('SELECT kind, title FROM core_notifications WHERE user_id = ?', admin)
    expect(rows).toContainEqual({ kind: 'payroll.payday', title: 'Ödeme günü bugün: 02.2026 bordrosu kesinleşmedi' })
    expect(rows.map((r) => r.kind)).toContain('payroll.parameter-expiring')
    await expect(run('send-reminders', {}, admin)).rejects.toThrow()
  })

  it('çalışma alanı ayın adımlarını ve sıradaki işi gösterir', async () => {
    const page = (await web.get('/payroll/workspace')).text
    for (const text of ['İlgilenmeniz gerekenler', '02.2026 adımları', 'Ayın girişlerini tamamlayın', 'Ücret hesaplayıcı']) shows(page, text)
    shows((await web.get(`/payroll/periods/${february}`)).text, 'Ayın adımları')
  })
})
