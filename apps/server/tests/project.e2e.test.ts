/**
 * project modülü (Modül Kitapçığı project, MVP). Kabul kriterleri "kabul N" ile işaretlidir; kabul 3 (hakediş) ve
 * kabul 4 (satış siparişinden proje) kitapçıkta v1.1'dedir.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Guclu-Anahtar-12'
interface Doc {
  id: string
  version: number
  status: string
  code: string
}
interface Sheet extends Doc {
  projectId: string
  taskId: string | null
  userId: string
  workDate: string
  hours: string
  billable: boolean
  billRate: string | null
  invoiceId: string
  rejectReason: string
}
interface Invoice {
  id: string
  version: number
  status: string
  partnerId: string
  totals: { subtotal: string; tax: string }
  lines: Array<{ description: string; qty: string; unitPrice: string; netAmount: string }>
}
interface Budget {
  projectId: string
  usedHours: string
  hoursPercent: number | null
  cost: string | null
  amountPercent: number | null
  invoicedAmount: string
  unbilledAmount: string
}
interface Week {
  rows: Array<{ projectId: string; taskId: string | null; total: string; cells: Array<{ draft: string; locked: string }> }>
  total: string
  drafts: number
  rejected: Array<{ reason: string }>
  choices: Array<{ value: string }>
}
const MONDAY = '2026-03-02'

describe('Proje', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let customer: string
  let vat20: string
  let statuses: Record<string, string>
  /** Mert proje yöneticisi, Can ekip üyesi, Ece ekip dışı */
  const users: Record<string, string> = {}
  let next = 0

  const run = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`project.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`project.${name}.v1`, input, companyId, user)
  const db = <T>(sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare(sql).all(...args) as T[]
    file.close()
    return rows
  }
  const events = <T>(name: string) => db<{ payload: string }>('SELECT payload FROM core_outbox WHERE event_name = ?', name).map((r) => JSON.parse(r.payload) as T)
  const notices = (user: string, kind: string) => db<{ title: string }>('SELECT title FROM core_notifications WHERE user_id = ? AND kind = ?', user, kind)
  const project = (over: Record<string, unknown> = {}) => {
    const code = `P-${++next}`
    return run('create-project', { code, name: `Proje ${next}`, partnerId: customer, billingType: 'time_material', managerUserId: users.mert, privacy: 'team', currencyCode: 'TRY', hourlyRate: '1500', taxId: vat20, ...over })
  }
  /** Yöneticisi Mert, üyesi Can olan proje */
  const staffed = async (over: Record<string, unknown> = {}, member: Record<string, unknown> = {}) => {
    const p = await project(over)
    await run('create-member', { projectId: p.id, userId: users.can, ...member })
    return p
  }
  const log = (projectId: string, workDate: string, hours: string, over: Record<string, unknown> = {}, user = users.can) =>
    run<Sheet>('create-timesheet', { projectId, userId: user, workDate, hours, billable: true, ...over }, user)
  const act = (name: string, doc: Doc, user?: string, over: Record<string, unknown> = {}) => run<Sheet>(`${name}-timesheet`, { id: doc.id, version: doc.version, ...over }, user)
  const approved = async (projectId: string, workDate: string, hours: string, over: Record<string, unknown> = {}) =>
    act('approve', await act('submit', await log(projectId, workDate, hours, over), users.can), users.mert)
  const sheet = (id: string) => ask<Sheet>('get-timesheet', { id })
  const budget = async (projectId: string, user?: string) => (await ask<Budget[]>('list-project-budgets', { projectId }, user))[0]!
  const account = async (name: string, permissions: string[]) => {
    const email = `${name}@acme.test`
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: `Rol ${name}`, permissions }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name, email, password: PASSWORD }, companyId)
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    users[name] = user.id
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'project'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    users.admin = (await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId))[0]!.id
    const taxes = await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>('base.list-taxes.v1', {}, companyId)
    vat20 = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator)!.id
    const taxOfficeId = (await harness.query<Array<{ id: string }>>('base.list-tax-offices.v1', {}, companyId))[0]!.id
    const partner = await harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['customer'] }, companyId)
    customer = await withInvoiceAddress(harness, companyId, partner.id)
    await run('load-default-task-statuses', {})
    statuses = Object.fromEntries((await ask<Doc[]>('list-task-statuses')).map((s) => [s.code, s.id]))
    const self = ['workspace.read', 'project.read', 'member.read', 'task-status.read', 'task.read', 'task.update', ...['read', 'create', 'update', 'delete', 'submit', 'withdraw'].map((x) => `timesheet.${x}`)].map((x) => `project.${x}`)
    await account('mert', [...self, 'project.task.create', 'project.member.create', 'project.timesheet.approve', 'project.timesheet.reject', 'project.timesheet.invoice'])
    await account('can', self)
    await account('ece', self)
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 1: onaylı 10 saat × 1.500 TL, 15.000 TL taslak fatura olur; iptalde kayıtlar onaylıya döner', async () => {
    const p = await staffed()
    const rows = [await approved(p.id, MONDAY, '6'), await approved(p.id, '2026-03-03', '4')]
    expect(rows.map((r) => r.status)).toEqual(['approved', 'approved'])
    expect(events('project.timesheet-approved.v1')).toContainEqual({ timesheetId: rows[0]!.id, projectId: p.id, userId: users.can, workDate: MONDAY, hours: '6', billable: true })
    expect((await budget(p.id)).unbilledAmount).toMatch(/^15000(\.0+)?$/)

    const ids = rows.map((r) => r.id)
    // Zaman faturalama izni, fatura taslağı açma iznini içermez.
    await expect(run('invoice-timesheets', { projectId: p.id, ids }, users.mert)).rejects.toThrow(/finance.invoice.create/)
    const { invoiceId } = await run<{ invoiceId: string }>('invoice-timesheets', { projectId: p.id, ids, invoiceDate: '2026-03-10' })
    const invoice = await harness.query<Invoice>('finance.get-invoice.v1', { id: invoiceId }, companyId)
    expect(invoice).toMatchObject({ status: 'draft', partnerId: customer })
    expect(invoice.lines).toHaveLength(1)
    expect(Number(invoice.lines[0]!.qty)).toBe(10)
    expect(Number(invoice.lines[0]!.netAmount)).toBe(15000)
    expect(Number(invoice.totals.tax)).toBe(3000)
    expect(invoice.lines[0]!.description).toContain('02.03.2026 - 03.03.2026')
    expect(await sheet(ids[0]!)).toMatchObject({ status: 'invoiced', invoiceId })
    expect(await ask<Sheet[]>('list-billable-time', { projectId: p.id })).toEqual([])
    await expect(run('invoice-timesheets', { projectId: p.id, ids })).rejects.toThrow(/bu durumda yapılamaz/)
    await expect(act('withdraw', await sheet(ids[0]!))).rejects.toThrow(/bu durumda yapılamaz/)
    expect(Number((await budget(p.id)).invoicedAmount)).toBe(15000)

    const posted = await harness.dispatch<Invoice>('finance.post-invoice.v1', { id: invoiceId, version: invoice.version }, companyId)
    await harness.drainOutbox()
    expect(await sheet(ids[0]!)).toMatchObject({ status: 'invoiced' })
    await harness.dispatch('finance.cancel-invoice.v1', { id: invoiceId, version: posted.version, reason: 'Hatalı fatura' }, companyId)
    await harness.drainOutbox()
    for (const id of ids) expect(await sheet(id)).toMatchObject({ status: 'approved', invoiceId: '', billRate: null })

    // Aynı kayıtlar yeniden faturalanır; taslak silinince de geri döner.
    const again = await run<{ invoiceId: string }>('invoice-timesheets', { projectId: p.id, ids })
    expect(again.invoiceId).not.toBe(invoiceId)
    await harness.dispatch('finance.delete-invoice.v1', { id: again.invoiceId }, companyId)
    await harness.drainOutbox()
    expect(await sheet(ids[1]!)).toMatchObject({ status: 'approved', invoiceId: '' })
    await expect(run('release-invoiced-timesheets', { invoiceId }, users.admin)).rejects.toThrow()
  })

  it('fatura: üyenin ücreti projeninkinden önce gelir; ücretsiz, faturalanmayan ve sabit fiyatlı işler faturalanmaz', async () => {
    const p = await staffed({}, { billRate: '2000' })
    const free = await run('create-task', { name: 'İç toplantı', projectId: p.id, priority: 'normal', billable: false })
    const paid = await approved(p.id, MONDAY, '2')
    const meeting = await approved(p.id, MONDAY, '1', { taskId: free.id })
    expect(meeting.billable).toBe(false)
    expect((await ask<Array<Sheet & { rate: string }>>('list-billable-time', { projectId: p.id })).map((r) => [r.id, Number(r.rate)])).toEqual([[paid.id, 2000]])
    await expect(run('invoice-timesheets', { projectId: p.id, ids: [meeting.id] })).rejects.toThrow(/faturalanabilir değil/)

    const unrated = await staffed({ hourlyRate: '' })
    const row = await approved(unrated.id, '2026-03-04', '1')
    await expect(run('invoice-timesheets', { projectId: unrated.id, ids: [row.id] })).rejects.toThrow(/Saat ücreti eksik/)
    await expect(run('invoice-timesheets', { projectId: p.id, ids: [paid.id, row.id] })).rejects.toThrow(/aynı projede/)
    expect(await sheet(paid.id)).toMatchObject({ status: 'approved' })

    const fixed = await staffed({ billingType: 'fixed' })
    const work = await approved(fixed.id, '2026-03-05', '1')
    await expect(run('invoice-timesheets', { projectId: fixed.id, ids: [work.id] })).rejects.toThrow(/Zaman ve malzeme/)
  })

  it('kabul 2: kapalı projeye zaman girilemez; açık zaman kaydı varken proje kapanmaz', async () => {
    const p = await staffed()
    const draft = await log(p.id, MONDAY, '1')
    const started = await run('start-project', { id: p.id, version: p.version })
    await expect(run('close-project', { id: p.id, version: started.version })).rejects.toThrow()
    await run('delete-timesheet', { id: draft.id }, users.can)
    const closed = await run('close-project', { id: p.id, version: (await ask<Doc>('get-project', { id: p.id })).version })
    expect(closed.status).toBe('done')
    expect(events<{ projectId: string }>('project.project-closed.v1').map((e) => e.projectId)).toContain(p.id)
    await expect(log(p.id, MONDAY, '1')).rejects.toThrow()
    await expect(run('save-timesheet-week', { from: MONDAY, rows: [{ projectId: p.id, hours: ['1'] }] }, users.can)).rejects.toThrow()
    expect((await ask<Week>('get-timesheet-week', { date: MONDAY }, users.can)).choices.map((c) => c.value)).not.toContain(p.id)
  })

  it('kabul 5: ekip gizlilikli projeyi üye olmayan göremez; görev ve zamanı da görünmez', async () => {
    const team = await staffed()
    const open = await project({ privacy: 'company' })
    const task = await run('create-task', { name: 'Gizli görev', projectId: team.id, priority: 'normal' })
    const time = await log(team.id, '2026-03-06', '1')
    const seen = async (user: string) => (await ask<Doc[]>('list-projects', {}, users[user])).map((x) => x.id)
    expect(await seen('can')).toEqual(expect.arrayContaining([team.id, open.id]))
    expect(await seen('mert')).toContain(team.id)
    const ece = await seen('ece')
    expect(ece).toContain(open.id)
    expect(ece).not.toContain(team.id)
    await expect(ask('get-project', { id: team.id }, users.ece)).rejects.toThrow(/bulunamadı/)
    await expect(ask('get-task', { id: task.id }, users.ece)).rejects.toThrow(/bulunamadı/)
    await expect(ask('get-task-time', { taskId: task.id }, users.ece)).rejects.toThrow(/bulunamadı/)
    await expect(ask('get-timesheet', { id: time.id }, users.ece)).rejects.toThrow(/bulunamadı/)
    await expect(log(team.id, MONDAY, '1', {}, users.ece)).rejects.toThrow()
    await expect(run('create-task', { name: 'x', projectId: team.id, priority: 'normal', assigneeId: users.ece })).rejects.toThrow()
    expect(await ask('list-projects-by-partner', { partnerId: customer }, users.ece)).not.toContainEqual(expect.objectContaining({ id: team.id }))
  })

  it('zaman kuralları: kayıt birimi, günlük sınır, geçersiz gün ve başkası adına yazma', async () => {
    const p = await staffed()
    await expect(log(p.id, MONDAY, '1.1')).rejects.toThrow()
    await expect(log(p.id, '2026-02-30', '1')).rejects.toThrow()
    await expect(log(p.id, '2026-04-01', '0')).rejects.toThrow()
    await log(p.id, '2026-04-01', '20')
    await expect(log(p.id, '2026-04-01', '5')).rejects.toThrow()
    expect((await ask<Sheet[]>('list-timesheets', {}, users.can)).filter((r) => r.workDate === '2026-04-01')).toHaveLength(1)
    await expect(run('create-timesheet', { projectId: p.id, userId: users.mert, workDate: '2026-04-02', hours: '1' }, users.can)).rejects.toThrow()
  })

  it('onay: yalnızca proje yöneticisi onaylar, ret nedeni kişiye ulaşır, onaylıyı kişi geri alamaz', async () => {
    const p = await staffed()
    const sent = await act('submit', await log(p.id, '2026-04-06', '3'), users.can)
    expect(notices(users.mert!, 'project.timesheet-submitted').length).toBeGreaterThan(0)
    await expect(run('update-timesheet', { id: sent.id, version: sent.version, projectId: p.id, userId: users.can, workDate: '2026-04-06', hours: '9' }, users.can)).rejects.toThrow()
    await expect(act('approve', sent, users.can)).rejects.toThrow()
    const other = await project({ managerUserId: users.admin, privacy: 'company' })
    const foreign = await act('submit', await log(other.id, '2026-04-06', '1'), users.can)
    expect((await ask<Sheet[]>('list-pending-timesheets', {}, users.mert)).map((r) => r.id)).not.toContain(foreign.id)
    await expect(run('approve-timesheets', { ids: [sent.id, foreign.id] }, users.mert)).rejects.toThrow()
    expect((await sheet(sent.id)).status).toBe('submitted')

    await expect(run('reject-timesheets', { ids: [sent.id] }, users.mert)).rejects.toThrow()
    await run('reject-timesheets', { ids: [sent.id], rejectReason: 'Görev seçilmemiş' }, users.mert)
    expect(await sheet(sent.id)).toMatchObject({ status: 'draft', rejectReason: 'Görev seçilmemiş' })
    expect(notices(users.can!, 'project.timesheet-rejected')).toHaveLength(1)
    const again = await act('submit', await sheet(sent.id), users.can)
    await run('approve-timesheets', { ids: [again.id] }, users.mert)
    const done = await sheet(sent.id)
    expect(done).toMatchObject({ status: 'approved', rejectReason: '' })
    await expect(act('withdraw', done, users.can)).rejects.toThrow(/proje yöneticisi/)
    expect((await act('withdraw', done, users.mert)).status).toBe('draft')
  })

  it('haftalık çizelge: hücre açar, değiştirir, siler ve haftayı onaya gönderir', async () => {
    const p = await staffed()
    const task = await run('create-task', { name: 'Analiz', projectId: p.id, priority: 'normal' })
    const from = '2026-05-04'
    const save = (hours: string[], over: Record<string, unknown> = {}) => run<{ saved: number; submitted: number }>('save-timesheet-week', { from, rows: [{ projectId: p.id, taskId: task.id, hours }], ...over }, users.can)
    const week = () => ask<Week>('get-timesheet-week', { date: '2026-05-06' }, users.can)
    expect(await save(['8', '7,5', '', '', '', '', ''])).toMatchObject({ saved: 2 })
    expect(await week()).toMatchObject({ total: '15.5', drafts: 2, rows: [{ taskId: task.id, total: '15.5' }] })
    expect(await save(['8', '6', '1'])).toMatchObject({ saved: 2 })
    expect(await save(['8', '', '1'])).toMatchObject({ saved: 1 })
    expect(await week()).toMatchObject({ total: '9', drafts: 2 })
    await expect(save(['25'])).rejects.toThrow()
    await expect(save(['0,1'])).rejects.toThrow()
    await expect(run('save-timesheet-week', { from: '2026-05-05', rows: [] }, users.can)).rejects.toThrow()
    expect(await week()).toMatchObject({ total: '9' })
    expect(await save(['8', '', '1'], { submit: true })).toEqual({ saved: 0, submitted: 2 })
    const sent = await week()
    expect(sent.rows[0]!.cells.slice(0, 3).map((c) => [c.draft, c.locked])).toEqual([['', '8'], ['', ''], ['', '1']])
    // Gelecek hafta aynı iş boş satır olarak gelir.
    expect((await ask<Week>('get-timesheet-week', { date: '2026-05-11' }, users.can)).rows).toMatchObject([{ taskId: task.id, total: '0' }])
    expect(await ask('get-task-time', { taskId: task.id }, users.mert)).toEqual({ hours: '9' })
  })

  it('bütçe: onaylı süre ve maliyet; eşikte uyarı gider; maliyeti yalnızca izinli kişi görür', async () => {
    const p = await staffed({ budgetHours: '10', budgetAmount: '10000' }, { costRate: '500' })
    await approved(p.id, '2026-06-01', '7')
    expect(notices(users.mert!, 'project.budget-alert')).toHaveLength(0)
    await approved(p.id, '2026-06-02', '1')
    expect(await budget(p.id)).toMatchObject({ usedHours: '8', hoursPercent: 80, amountPercent: 40 })
    expect(Number((await budget(p.id)).cost)).toBe(4000)
    expect(notices(users.mert!, 'project.budget-alert')).toHaveLength(1)
    await approved(p.id, '2026-06-03', '3')
    expect(notices(users.mert!, 'project.budget-alert').map((n) => n.title)).toContain('Proje bütçesi doldu')
    expect(await budget(p.id, users.can)).toMatchObject({ hoursPercent: 110, cost: null, amountPercent: null })
    const members = await ask<Array<{ projectId: string; costRate: string | null }>>('list-members', {}, users.can)
    expect(members.filter((m) => m.projectId === p.id).map((m) => m.costRate)).toEqual([null])
  })

  it('görev panosu: taşınan görev durum değiştirir, bitince olay yayımlar', async () => {
    const p = await staffed()
    const task = await run<Doc & { statusId: string }>('create-task', { name: 'Kurulum', projectId: p.id, priority: 'high', assigneeId: users.can, plannedEnd: '2026-01-05' })
    expect(task.statusId).toBe(statuses.YAPILACAK)
    const can = harness.client()
    await can.login('can@acme.test', PASSWORD)
    await can.get('/')
    expect((await can.get('/project/workspace')).text).toContain('05.01.2026 gecikti')
    const board = (await can.get(`/project/tasks/board?projectId=${p.id}`)).text
    for (const text of ['Kurulum', 'Yapılacak', 'Tamamlandı']) expect(board).toContain(text)
    const other = await run('create-task', { name: 'Başka projenin işi', projectId: (await staffed()).id, priority: 'low' })
    expect((await can.get(`/project/tasks/board?projectId=${p.id}`)).text).not.toContain('Başka projenin işi')
    expect((await can.post(`/project/tasks/${task.id}/move`, { statusId: statuses.BITTI! })).status).toBe(200)
    expect(events<{ taskId: string }>('project.task-done.v1').map((e) => e.taskId)).toEqual([task.id])

    // Projenin kendi durumu, başka projenin görevine verilemez.
    const own = await run('create-task-status', { code: 'TEST', name: 'Müşteri testinde', sequence: 10, projectId: p.id })
    expect((await can.get(`/project/tasks/board?projectId=${p.id}`)).text).toContain('Müşteri testinde')
    await expect(run('move-task', { id: other.id, statusId: own.id })).rejects.toThrow()
  })

  it('ekranlar açılır; çizelge, onay ve fatura formları çalışır; izinsiz erişim reddedilir', async () => {
    const p = await staffed({ budgetHours: '40', budgetAmount: '50000' }, { costRate: '600' })
    const task = await run('create-task', { name: 'Uyarlama', projectId: p.id, priority: 'normal', estimateHours: '10' })
    const can = harness.client()
    await can.login('can@acme.test', PASSWORD)
    await can.get('/')
    const form = { from: '2026-07-06', count: '2', work_0: '', h_0_0: '', work_1: `${p.id}|${task.id}`, h_1_0: '7,5' }
    const bad = await can.post('/project/timesheets/week', { ...form, h_1_1: '30' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('sınır 24 saat')
    expect((await can.post('/project/timesheets/week', { ...form, submit: '1' })).status).toBe(303)
    const week = await can.get('/project/timesheets/week?date=2026-07-08&saved=submitted')
    expect(week.text).toContain('7,5 kilitli')
    const [time] = (await ask<Sheet[]>('list-timesheets', {}, users.can)).filter((r) => r.projectId === p.id)
    expect(time!.status).toBe('submitted')

    const mert = harness.client()
    await mert.login('mert@acme.test', PASSWORD)
    await mert.get('/')
    expect((await mert.get('/project/timesheets/approvals')).text).toContain(`pick_${time!.id}`)
    expect((await mert.post('/project/timesheets/approvals', {})).text).toContain('En az bir kayıt seçin')
    expect((await mert.post('/project/timesheets/approvals/reject', { [`pick_${time!.id}`]: '1', rejectReason: '' })).status).toBe(422)
    expect((await mert.post('/project/timesheets/approvals', { [`pick_${time!.id}`]: '1' })).status).toBe(303)
    const [member] = await ask<Doc[]>('list-members')
    const pages = [
      'workspace', 'projects', 'projects/new', `projects/${p.id}`, 'projects/board', 'projects/reports/summary', 'members', `members/new?projectId=${p.id}`, `members/${member!.id}`,
      'task-statuses', 'task-statuses/new', `task-statuses/${statuses.BITTI}`, 'tasks', `tasks/new?projectId=${p.id}`, `tasks/${task.id}`, 'tasks/board', 'tasks/calendar', 'tasks/reports/summary',
      'timesheets', `timesheets/new?projectId=${p.id}&taskId=${task.id}`, `timesheets/${time!.id}`, 'timesheets/week', 'timesheets/approvals', 'timesheets/reports/time',
      'billing', `billing?projectId=${p.id}`, 'budgets', 'budgets?all=1', 'settings', 'pages/overview',
    ]
    const anonymous = harness.client()
    for (const path of pages) {
      const page = await web.get(`/project/${path}`)
      expect(page.status, path).toBe(200)
      expect(page.text.includes('@!component'), path).toBe(false)
      expect((await anonymous.get(`/project/${path}`)).status, path).not.toBe(200)
    }
    const card = (await web.get(`/project/projects/${p.id}`)).text
    for (const text of ['Onaylı süre', 'Maliyet', 'Zamanı faturala', 'Fatura bekleyen']) expect(card).toContain(text)
    expect((await can.get(`/project/projects/${p.id}`)).text).not.toContain('Maliyet')
    const invoiced = await web.post('/project/billing', { projectId: p.id, [`pick_${time!.id}`]: '1', invoiceDate: '2026-07-10' })
    expect(invoiced.status).toBe(303)
    expect(invoiced.headers.get('location')).toMatch(/^\/finance\/invoices\//)
    expect((await web.get(`/project/timesheets/${time!.id}`)).text).toContain(invoiced.headers.get('location')!)
    expect((await web.post('/project/billing', { projectId: p.id })).status).toBe(422)
    for (const path of ['billing', 'budgets', 'settings', 'timesheets/approvals']) expect((await can.get(`/project/${path}`)).status, path).not.toBe(200)
    expect((await can.get('/project/projects')).status).toBe(200)
  }, 30_000)

  it('ayar: onay istenmiyorsa gönderilen zaman doğrudan onaylanır', async () => {
    const current = await ask<{ version: number }>('get-settings')
    await run('update-settings', { ...current, requireApproval: false, timeUnit: '60' })
    const p = await staffed()
    await expect(log(p.id, '2026-08-03', '1.5')).rejects.toThrow()
    expect((await act('submit', await log(p.id, '2026-08-03', '2'), users.can)).status).toBe('approved')
  })
})
