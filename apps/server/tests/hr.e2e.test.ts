/**
 * hr modülü (Modül Kitapçığı hr, MVP). Kabul kriterleri "kabul N" ile işaretlidir; kabul 5 (açık zimmet uyarısı)
 * kitapçıkta v1.1'dedir.
 */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Guclu-Anahtar-12'
const TCKN = '10000000146'
const IBAN = 'TR330006100519786457841326'
interface Doc {
  id: string
  version: number
  number: string
  status: string
}
interface Person extends Doc {
  name: string
  stage: string
  departmentId: string | null
  managerId: string | null
  leftOn: string | null
}
interface Leave extends Doc {
  days: string
  approverUserId: string | null
  rejectReason: string
}
interface Entitlement {
  employeeId: string
  grantedOn: string
  days: string
  source: string
  seniorityYear: number | null
}
interface Balance {
  entitled: string
  used: string
  pending: string
  remaining: string
}

const today = new Date().toISOString().slice(0, 10)
const shift = (date: string, by: number) => new Date(Date.parse(date) + by * 86_400_000).toISOString().slice(0, 10)
/** Bugünden en az iki hafta sonraki pazartesi */
const futureMonday = (() => {
  let d = shift(today, 14)
  while (new Date(d).getUTCDay() !== 1) d = shift(d, 1)
  return d
})()

describe('İnsan kaynakları', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let department: string
  let position: string
  let types: Record<string, string>
  /** Ayşe (müdür) › Burak (şef) › Can (uzman); Deniz başka ekipte */
  const people: Record<string, Person> = {}
  const users: Record<string, string> = {}

  const run = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`hr.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`hr.${name}.v1`, input, companyId, user)
  const db = <T>(sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare(sql).all(...args) as T[]
    file.close()
    return rows
  }
  const events = <T>(name: string) => db<{ payload: string }>('SELECT payload FROM core_outbox WHERE event_name = ?', name).map((r) => JSON.parse(r.payload) as T)
  const hire = async (firstName: string, startDate: string, over: { birthDate?: string; managerId?: string; userId?: string } = {}) => {
    const { managerId, ...rest } = over
    const e = await run<Person>('create-employee', { firstName, lastName: 'Yılmaz', birthDate: '1990-05-01', ...rest })
    expect(e.stage).toBe('candidate')
    const draft = await run('create-employment', { employeeId: e.id, startDate, departmentId: department, positionId: position, contractType: 'indefinite', workType: 'full', ...(managerId ? { managerId } : {}) })
    await run('start-employment', { id: draft.id, version: draft.version })
    return ask<Person>('get-employee', { id: e.id })
  }
  const request = (employeeId: string, startDate: string, endDate: string, over: Record<string, unknown> = {}, user?: string) =>
    run<Leave>('create-leave-request', { employeeId, typeId: types.YILLIK, startDate, endDate, ...over }, user)
  const act = (name: string, doc: Doc, over: Record<string, unknown> = {}, user?: string) => run<Leave>(`${name}-leave-request`, { id: doc.id, version: doc.version, ...over }, user)
  const approved = async (employeeId: string, startDate: string, endDate: string, over: Record<string, unknown> = {}) =>
    act('approve', await act('submit', await request(employeeId, startDate, endDate, over)), {}, users.admin)
  const seniority = async (employeeId: string) =>
    (await ask<Entitlement[]>('list-leave-entitlements')).filter((e) => e.employeeId === employeeId && e.source === 'seniority').sort((a, b) => a.seniorityYear! - b.seniorityYear!)
  const balance = (employeeId: string) => ask<Balance>('get-leave-balance', { employeeId })
  const account = async (name: string, permissions: string[]) => {
    const email = `${name}@acme.test`
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: `Rol ${name}`, permissions }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name, email, password: PASSWORD }, companyId)
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    users[name] = user.id
    return user.id
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'hr'], env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    users.admin = (await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId))[0]!.id
    for (const name of ['termination-codes', 'leave-types', 'holidays']) await run(`load-default-${name}`, {})
    types = Object.fromEntries((await ask<Array<{ id: string; code: string }>>('list-leave-types')).map((t) => [t.code, t.id]))
    department = (await run('create-department', { code: 'OPR', name: 'Operasyon' })).id
    position = (await run('create-position', { code: 'UZM', name: 'Uzman' })).id
    const self = ['hr.workspace.read', 'hr.employee.read', 'hr.leave-type.read', ...['read', 'create', 'submit', 'cancel'].map((x) => `hr.leave-request.${x}`)]
    // Onay kuralları, onaylayanın Onay taleplerini görme izniyle denetlenir.
    const lead = [...self, 'base.approval.read', 'hr.leave-request.approve', 'hr.leave-request.reject']
    const [ayse, burak, can] = [await account('ayse', lead), await account('burak', lead), await account('can', self)]
    people.ayse = await hire('Ayşe', '2020-01-10', { userId: ayse })
    people.burak = await hire('Burak', '2021-03-01', { userId: burak, managerId: people.ayse.id })
    people.can = await hire('Can', '2022-02-01', { userId: can, managerId: people.burak.id })
    people.deniz = await hire('Deniz', '2023-12-01', { birthDate: '1974-06-01' })
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 1: 6. kıdem yılındaki personel 20 gün, 51 yaşındaki 2. yıl personeli 20 gün hak eder', async () => {
    const ayse = await seniority(people.ayse!.id)
    expect(ayse.slice(0, 6).map((e) => [e.seniorityYear, e.grantedOn, e.days])).toEqual([
      [1, '2021-01-10', '14'],
      [2, '2022-01-10', '14'],
      [3, '2023-01-10', '14'],
      [4, '2024-01-10', '14'],
      [5, '2025-01-10', '14'],
      [6, '2026-01-10', '20'],
    ])
    expect((await seniority(people.deniz!.id))[1]).toMatchObject({ seniorityYear: 2, grantedOn: '2025-12-01', days: '20' })
    // Günlük iş tekrar çalışınca aynı yılı ikinci kez yazmaz.
    expect(await run<{ accrued: number }>('run-daily', {})).toMatchObject({ accrued: 0 })
    expect(await seniority(people.ayse!.id)).toEqual(ayse)
    expect(events('hr.employee-hired.v1')).toContainEqual(expect.objectContaining({ employeeId: people.ayse!.id, startDate: '2020-01-10', departmentId: department }))
  })

  it('kabul 2: içinde resmî tatil olan pazartesi-cuma izni 4 gün sayılır', async () => {
    const r = await request(people.deniz!.id, '2026-04-20', '2026-04-24')
    expect(r).toMatchObject({ status: 'draft', days: '4' })
    // Arife öğleden sonra tatildir; rapor takvim günüyle sayılır ve belge ister.
    expect(await request(people.deniz!.id, '2026-05-25', '2026-05-29')).toMatchObject({ days: '1.5' })
    await expect(request(people.deniz!.id, '2026-04-20', '2026-04-26', { typeId: types.RAPOR })).rejects.toThrow(/Rapor ya da belge no/)
    expect(await request(people.deniz!.id, '2026-04-20', '2026-04-26', { typeId: types.RAPOR, documentNo: 'R-1' })).toMatchObject({ days: '7' })
    expect(await request(people.deniz!.id, '2026-04-20', '2026-04-20', { halfDay: true })).toMatchObject({ days: '0.5' })
    await expect(request(people.deniz!.id, '2026-04-25', '2026-04-26')).rejects.toThrow()
    await expect(request(people.deniz!.id, '2026-02-30', '2026-03-02')).rejects.toThrow()
    await expect(request(people.deniz!.id, '2026-06-01', '2026-06-05', { typeId: types.EVLILIK })).rejects.toThrow()
    await expect(request(people.deniz!.id, '2023-11-20', '2023-11-21')).rejects.toThrow()
  })

  it('kabul 3: onaylanan izin leave-approved, iptali leave-cancelled yayımlar', async () => {
    const id = people.can!.id
    const before = await balance(id)
    const draft = await request(id, futureMonday, shift(futureMonday, 1), {}, users.can)
    const sent = await act('submit', draft, {}, users.can)
    expect(sent).toMatchObject({ status: 'submitted', approverUserId: users.burak })
    expect(await balance(id)).toMatchObject({ pending: sent.days })
    expect(db<{ kind: string }>('SELECT kind FROM core_notifications WHERE user_id = ?', users.burak)).toContainEqual({ kind: 'hr.leave-request-requested' })
    await expect(request(id, futureMonday, futureMonday).then((r) => act('submit', r))).rejects.toThrow(/başka bir izin var/)

    const done = await act('approve', sent, {}, users.burak)
    expect(done.status).toBe('approved')
    const away = (date: string) => ask<string[]>('list-absent-users', { date })
    expect(await away(futureMonday)).toEqual([users.can])
    expect(await away('2025-01-02')).toEqual([])
    const payload = { leaveRequestId: done.id, employeeId: id, leaveTypeCode: 'YILLIK', isPaid: true, startDate: futureMonday, endDate: shift(futureMonday, 1), days: sent.days }
    expect(events('hr.leave-approved.v1')).toContainEqual(payload)
    expect(await ask('is-on-leave', { employeeId: id, date: futureMonday })).toBe(true)
    expect(await ask('get-leaves', { employeeId: id, from: futureMonday, to: futureMonday })).toHaveLength(1)
    expect(events('hr.leave-cancelled.v1')).toEqual([])

    await act('cancel', done, {}, users.can)
    expect(events('hr.leave-cancelled.v1')).toEqual([payload])
    expect(await ask('is-on-leave', { employeeId: id, date: futureMonday })).toBe(false)
    expect(await balance(id)).toEqual(before)
  })

  it('kişi kendi talebini onaylayamaz; ret nedeni zorunludur; yetersiz bakiye onaya gitmez', async () => {
    const own = await act('submit', await request(people.burak!.id, '2026-06-01', '2026-06-02'))
    expect(own.approverUserId).toBe(users.ayse)
    await expect(act('approve', own, {}, users.burak)).rejects.toThrow(/kendi izni için/)
    await expect(act('reject', own, {}, users.ayse)).rejects.toThrow()
    expect(await act('reject', own, { rejectReason: 'Yoğun dönem' }, users.ayse)).toMatchObject({ status: 'rejected', rejectReason: 'Yoğun dönem' })
    const long = await request(people.can!.id, '2026-06-01', '2026-12-31')
    await expect(act('submit', long)).rejects.toThrow(/bakiyesi yetersiz/)
    expect((await ask<{ warnings: string[] }>('get-leave-request-check', { id: long.id })).warnings.join()).toContain('bakiyesi yetersiz')
  })

  it('erken dönüşte izni yönetici kısaltır; kişi kendi iznini kısaltamaz', async () => {
    const id = people.can!.id
    const leave = await approved(id, '2026-06-08', '2026-06-12')
    expect(leave.days).toBe('5')
    await expect(act('cancel', leave)).rejects.toThrow(/Başlamış izin/)
    await expect(act('shorten', leave, { endDate: '2026-06-09' }, users.can)).rejects.toThrow(/kendi izni için/)
    expect(await act('shorten', leave, { endDate: '2026-06-09' }, users.admin)).toMatchObject({ days: '2', status: 'approved' })
    expect(events<{ leaveRequestId: string; days: string }>('hr.leave-approved.v1').filter((e) => e.leaveRequestId === leave.id).map((e) => e.days)).toEqual(['5', '2'])
    expect((await balance(id)).used).toBe('2')
  })

  it('kabul 4: TCKN maskeli görünür, şifreli saklanır, görüntüleme denetim kaydına yazılır', async () => {
    const employeeId = people.can!.id
    await expect(run('update-employee-identity', { employeeId, version: 0, nationalId: '12345678901' })).rejects.toThrow()
    await run('update-employee-identity', { employeeId, version: 0, nationalId: TCKN, iban: IBAN, disabilityDegree: '2' })
    await expect(run('update-employee-identity', { employeeId: people.deniz!.id, version: 0, nationalId: TCKN })).rejects.toThrow()
    const stored = db<Record<string, string>>('SELECT * FROM hr_employee_identities')
    expect(JSON.stringify(stored)).not.toContain(TCKN)
    expect(JSON.stringify(stored)).not.toContain(IBAN)

    const masked = await ask<{ nationalId: string; iban: string }>('get-employee-identity', { employeeId }, users.burak)
    expect(masked.nationalId).toMatch(/^\D+46$/)
    expect(masked.iban).toMatch(/1326$/)
    const boss = harness.client()
    await boss.login('burak@acme.test', PASSWORD)
    await boss.get('/')
    const card = await boss.get(`/hr/employees/${employeeId}`)
    expect(card.status).toBe(200)
    expect(card.text).toContain(masked.nationalId)
    expect(card.text).not.toContain(TCKN)
    expect(card.text).not.toContain('Göster ve düzenle')
    expect((await boss.post(`/hr/employees/${employeeId}/identity`, {})).text).not.toContain(TCKN)
    await expect(ask('reveal-employee-identity', { employeeId }, users.burak)).rejects.toThrow()

    const views = () => db<{ actor: string }>("SELECT * FROM core_audit_log WHERE action LIKE 'hr.record-identity-view%'").length
    const before = views()
    await expect(ask('reveal-employee-identity', { employeeId }, users.admin)).rejects.toThrow(/denetim kaydına/)
    expect((await web.get(`/hr/employees/${employeeId}`)).text).not.toContain(TCKN)
    const shown = await web.post(`/hr/employees/${employeeId}/identity`, {})
    expect(shown.status).toBe(200)
    expect(shown.text).toContain(TCKN)
    expect(views()).toBeGreaterThan(before)
    expect(JSON.stringify(db('SELECT * FROM core_audit_log'))).not.toContain(TCKN)
    const saved = await web.post(`/hr/employees/${employeeId}/identity/update`, { version: '1', nationalId: TCKN, iban: '', disabilityDegree: '' })
    expect(saved.status).toBe(303)
    const bad = await web.post(`/hr/employees/${employeeId}/identity/update`, { version: '2', nationalId: '111', iban: '', disabilityDegree: '' })
    expect(bad.status).toBe(422)
  })

  it('kabul 6: yönetici yalnızca doğrudan ve dolaylı astlarını görür', async () => {
    const names = async (user: string) => (await ask<Person[]>('list-employees', {}, users[user])).map((e) => e.name.split(' ')[0]).sort()
    expect(await names('ayse')).toEqual(['Ayşe', 'Burak', 'Can'])
    expect(await names('burak')).toEqual(['Burak', 'Can'])
    expect(await names('can')).toEqual(['Can'])
    await expect(ask('get-employee', { id: people.deniz!.id }, users.ayse)).rejects.toThrow(/bulunamadı/)
    await expect(ask('get-leave-balance', { employeeId: people.ayse!.id }, users.can)).rejects.toThrow(/bulunamadı/)
    await expect(request(people.ayse!.id, '2026-07-01', '2026-07-01', {}, users.can)).rejects.toThrow()
    const own = (await ask<Array<{ employeeId: string }>>('list-leave-requests', {}, users.can)).map((r) => r.employeeId)
    expect(new Set(own)).toEqual(new Set([people.can!.id]))
    expect((await ask<Array<{ name: string }>>('list-leave-balances', {}, users.burak)).map((b) => b.name)).toEqual(['Burak Yılmaz', 'Can Yılmaz'])

    // Yöneticisi seçilmemiş personelin yöneticisi, departmanının yöneticisidir.
    const d = await ask<Doc>('get-department', { id: department })
    await run('update-department', { id: d.id, version: d.version, code: 'OPR', name: 'Operasyon', managerId: people.ayse!.id })
    expect(await ask('get-manager-of', { employeeId: people.deniz!.id })).toMatchObject({ employeeId: people.ayse!.id, userId: users.ayse })
    expect(await names('ayse')).toEqual(['Ayşe', 'Burak', 'Can', 'Deniz'])
  })

  it('yöneticiler döngü oluşturamaz; görev değişikliği personele yansır ve olay yayımlar', async () => {
    const [ayse, burak] = await Promise.all(['ayse', 'burak'].map(async (k) => (await ask<Array<Doc & { employeeId: string; startDate: string }>>('list-employments')).find((e) => e.employeeId === people[k]!.id)!))
    const input = (e: typeof ayse, over: Record<string, unknown>) => ({ id: e!.id, version: e!.version, employeeId: e!.employeeId, startDate: e!.startDate, departmentId: department, positionId: position, contractType: 'indefinite', workType: 'full', ...over })
    await expect(run('update-employment', input(ayse, { managerId: people.can!.id }))).rejects.toThrow()
    const sales = (await run('create-department', { code: 'SAT', name: 'Satış' })).id
    await run('update-employment', input(burak, { departmentId: sales, managerId: people.ayse!.id }))
    expect(await ask<Person>('get-employee', { id: people.burak!.id })).toMatchObject({ departmentId: sales, managerId: people.ayse!.id })
    expect(events('hr.employee-updated.v1')).toContainEqual({ employeeId: people.burak!.id, departmentId: sales, positionId: position, managerId: people.ayse!.id })
  })

  it('işten çıkış kalan izni kapatır, olay yayımlar; yeniden giriş yeni dönemle yapılır', async () => {
    const eda = await hire('Eda', '2023-01-02')
    const [code] = await ask<Array<{ id: string; code: string }>>('list-termination-codes')
    const [open] = (await ask<Array<Doc & { employeeId: string }>>('list-employments')).filter((e) => e.employeeId === eda.id)
    const base = { employeeId: eda.id, startDate: '2023-01-02', departmentId: department, positionId: position, contractType: 'indefinite', workType: 'full' }
    await expect(run('create-employment', { ...base, startDate: '2026-01-02' })).rejects.toThrow()
    await expect(run('terminate-employment', { id: open!.id, version: open!.version })).rejects.toThrow(/Son çalışma günü/)
    // Çıkış 2025 sonunda; 2026'daki yıl dönümü hak edişi yazılmış olsa da sayılmaz.
    const leave = await approved(eda.id, '2025-06-02', '2025-06-04')
    const waiting = await act('submit', await request(eda.id, '2025-07-01', '2025-07-01'))
    const ready = await run('update-employment', { ...base, id: open!.id, version: open!.version, endDate: '2025-12-31', terminationCodeId: code!.id })
    await expect(run('terminate-employment', { id: ready.id, version: ready.version })).rejects.toThrow(/onay bekliyor/)
    await act('cancel', waiting)
    const ended = await run<Doc & { remainingLeave: string }>('terminate-employment', { id: ready.id, version: ready.version })
    const remaining = String(28 - Number(leave.days))
    expect(ended).toMatchObject({ status: 'ended', remainingLeave: remaining })
    expect(events('hr.employee-terminated.v1')).toEqual([{ employeeId: eda.id, employmentId: ended.id, terminationCode: code!.code, lastDay: '2025-12-31', remainingLeaveDays: remaining }])
    expect(await balance(eda.id)).toMatchObject({ remaining: '0' })
    expect(await ask<Person>('get-employee', { id: eda.id })).toMatchObject({ stage: 'terminated', leftOn: '2025-12-31' })
    await expect(request(eda.id, '2026-02-02', '2026-02-02')).rejects.toThrow()

    await expect(run('create-employment', { ...base, startDate: '2025-12-31' })).rejects.toThrow()
    const again = await run('create-employment', { ...base, startDate: '2026-02-02' })
    await run('start-employment', { id: again.id, version: again.version })
    expect(await ask<Person>('get-employee', { id: eda.id })).toMatchObject({ stage: 'active', leftOn: null })
    // 4857 md. 54: önceki dönemin süresi kıdeme eklenir; önceki dönem üç yıldan bir gün eksik bitti.
    expect((await seniority(eda.id)).map((e) => [e.seniorityYear, e.grantedOn])).toEqual([[1, '2024-01-02'], [2, '2025-01-02'], [3, '2026-02-03']])
  })

  it('onay kuralı varsa yönetici onayından sonra kural işler', async () => {
    await harness.dispatch('base.create-approval-rule.v1', { name: 'İzin', documentType: 'hr.leave-request-approve', priority: 10, steps: [{ approverType: 'user', approverId: users.ayse }] }, companyId)
    const sent = await act('submit', await request(people.can!.id, '2026-09-07', '2026-09-08'))
    const waiting = await act('approve', sent, {}, users.burak)
    expect(waiting.status).toBe('pending_approval')
    const [open] = await harness.query<Array<{ id: string }>>('base.list-approval-requests.v1', { status: 'pending', scope: 'to-me' }, companyId, users.ayse)
    await harness.dispatch('base.approve-request.v1', { id: open!.id }, companyId, users.ayse)
    await harness.drainOutbox()
    expect(await ask<Leave>('get-leave-request', { id: sent.id })).toMatchObject({ status: 'approved' })
    expect(events<{ leaveRequestId: string }>('hr.leave-approved.v1').filter((e) => e.leaveRequestId === sent.id)).toHaveLength(1)
  })

  it('ekranlar açılır; ret, kısaltma ve hak ediş düğmeleri çalışır; izinsiz erişim reddedilir', async () => {
    const [employment] = await ask<Doc[]>('list-employments')
    const [entitlement] = await ask<Doc[]>('list-leave-entitlements')
    const leave = await approved(people.deniz!.id, '2026-08-03', '2026-08-05').catch(async () => (await ask<Leave[]>('list-leave-requests')).find((r) => r.status === 'pending_approval')!)
    const sent = await act('submit', await request(people.deniz!.id, '2026-10-05', '2026-10-05'))
    const pages = [
      'workspace', 'departments', 'departments/new', `departments/${department}`, 'positions', 'positions/new', `positions/${position}`,
      'employees', 'employees/new', `employees/${people.deniz!.id}`, 'employees/reports/headcount', 'termination-codes', 'termination-codes/new',
      'employments', 'employments/new', `employments/${employment!.id}`, 'employments/reports/turnover', 'leave-types', 'leave-types/new',
      'leave-entitlements', 'leave-entitlements/new', `leave-entitlements/${entitlement!.id}`, 'leave-balances',
      'leave-requests', 'leave-requests/new', `leave-requests/${leave.id}`, `leave-requests/${sent.id}`, 'leave-requests/reports/usage', 'leave-requests/calendar',
      'holidays', 'holidays/new', 'settings', 'pages/overview',
    ]
    const anonymous = harness.client()
    for (const path of pages) {
      const page = await web.get(`/hr/${path}`)
      expect(page.status, path).toBe(200)
      expect(page.text, path).not.toContain('@!component')
      expect((await anonymous.get(`/hr/${path}`)).status, path).not.toBe(200)
    }
    expect((await web.get('/hr/leave-balances')).text).toContain('Deniz Yılmaz')
    expect((await web.get(`/hr/employees/${people.deniz!.id}`)).text).toContain('Yıllık izin bakiyesi')
    const screen = (await web.get(`/hr/leave-requests/${sent.id}`)).text
    expect(screen).toContain('Reddetme nedeni')
    // Takvimde izin, sürdüğü her günde personelin adıyla görünür.
    const month = (await web.get('/hr/leave-requests/calendar?month=2026-06')).text
    expect(month.match(/class="ax-month__item[^>]*title="Can Yılmaz"/g)).toHaveLength(2)
    expect((await web.post(`/hr/leave-requests/${sent.id}/reject`, { version: String(sent.version), rejectReason: '' })).status).toBe(422)
    expect((await web.post(`/hr/leave-requests/${sent.id}/reject`, { version: String(sent.version), rejectReason: 'Sayım var' })).status).toBe(303)
    expect((await web.get(`/hr/leave-requests/${sent.id}`)).text).toContain('Sayım var')
    expect((await web.post('/hr/leave-entitlements/calculate', {})).status).toBe(303)

    const short = (await ask<Array<Leave & { startDate: string; endDate: string }>>('list-leave-requests')).find((r) => r.status === 'approved' && r.startDate !== r.endDate)!
    expect((await web.get(`/hr/leave-requests/${short.id}`)).text).toContain('Yeni bitiş')
    expect((await web.post(`/hr/leave-requests/${short.id}/shorten`, { version: String(short.version), endDate: short.startDate })).status).toBe(303)

    const can = harness.client()
    await can.login('can@acme.test', PASSWORD)
    await can.get('/')
    expect((await can.get('/hr/leave-requests/new')).text).toContain('Can Yılmaz')
    expect((await can.get('/hr/employees')).text).not.toContain('Deniz')
    expect((await can.get(`/hr/employees/${people.deniz!.id}`)).status).toBe(404)
    for (const path of ['employments', 'settings', 'leave-entitlements']) expect((await can.get(`/hr/${path}`)).status, path).not.toBe(200)
  }, 30_000)

  it('ayarlar: avans izin açılınca bakiye eksiye düşebilir, cumartesi iş günü sayılabilir', async () => {
    const current = await ask<{ version: number }>('get-settings')
    await run('update-settings', { ...current, allowAdvance: true, saturdayWorkday: true })
    const fatma = await hire('Fatma', shift(today, -30))
    const start = futureMonday
    const sent = await act('submit', await request(fatma.id, start, shift(start, 6)))
    expect(Number(sent.days)).toBeGreaterThan(4)
    expect(await balance(fatma.id)).toMatchObject({ entitled: '0', remaining: `-${sent.days}` })
  })
})
