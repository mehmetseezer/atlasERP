/**
 * project v1.1 (Modül Kitapçığı project): bağımlılık ve Gantt, kilometre taşı, hakediş (kabul 3), masraf, kârlılık,
 * kapasite ve siparişten proje (kabul 4).
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Personel-Parola-1'
const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const addDays = (date: string, by: number) => iso(Date.parse(date) + by * DAY)

interface Doc {
  id: string
  version: number
  status: string
  invoiceId: string
}
interface Bill extends Doc {
  number: string
  cumulativeAmount: string
  previousAmount: string
  thisAmount: string
}
interface Task extends Doc {
  number: string
  statusId: string
  plannedStart: string
  plannedEnd: string
}

describe('Proje · planlama ve faturalama', () => {
  let harness: HttpHarness
  let companyId: string
  let customer: string
  let web: ReturnType<HttpHarness['client']>
  let statuses: Record<string, string>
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
  const step = <T = Doc>(name: string, type: string, doc: Doc, user?: string) => run<T>(`${name}-${type}`, { id: doc.id, version: doc.version }, user)
  const project = (over: Record<string, unknown> = {}) => {
    const code = `P-${++next}`
    return run('create-project', { code, name: `Proje ${next}`, partnerId: customer, billingType: 'fixed', managerUserId: users.mert, privacy: 'team', currencyCode: 'TRY', ...over })
  }
  const task = (projectId: string, name: string, over: Record<string, unknown> = {}) => run<Task>('create-task', { projectId, name, priority: 'normal', ...over })
  const net = async (invoiceId: string) =>
    (await harness.query<{ lines: Array<{ netAmount: string }> }>('finance.get-invoice.v1', { id: invoiceId }, companyId)).lines.map((l) => Number(l.netAmount))
  const settings = async (over: Record<string, unknown>) => {
    const current = await ask<Record<string, unknown>>('get-settings')
    await run('update-settings', { ...current, ...over })
  }
  const account = async (name: string, permissions: string[]) => {
    const email = `${name}@acme.test`
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: `Rol ${name}`, permissions }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name, email, password: PASSWORD }, companyId)
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    users[name] = user.id
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'sales', 'hr', 'project'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    users.admin = (await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId))[0]!.id
    const taxOfficeId = (await harness.query<Array<{ id: string }>>('base.list-tax-offices.v1', {}, companyId))[0]!.id
    const partner = await harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['customer'] }, companyId)
    customer = await withInvoiceAddress(harness, companyId, partner.id)
    await run('load-default-task-statuses', {})
    statuses = Object.fromEntries((await ask<Array<{ code: string; id: string }>>('list-task-statuses')).map((s) => [s.code, s.id]))
    await account('mert', ['project.project.read', 'project.task.read', 'project.task.update', 'project.milestone.read', 'project.expense.read', 'project.progress-bill.read', 'project.task-link.read'])
    await account('ece', ['project.project.read', 'project.task.read', 'project.milestone.read', 'project.expense.read', 'project.progress-bill.read', 'project.task-link.read'])
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 3: %25 sonrası %40 hakediş 150.000 TL olur; faturalanır, fatura silinince onaylıya döner', async () => {
    const p = await project({ billingType: 'progress', contractAmount: '1000000' })
    const bill = (progressPercent: string, periodEnd: string, projectId = p.id) => run<Bill>('create-progress-bill', { projectId, periodEnd, progressPercent })
    const first = await bill('25', '2026-03-31')
    expect(first).toMatchObject({ status: 'draft', cumulativeAmount: '250000.00', previousAmount: '0.00', thisAmount: '250000.00' })
    await expect(bill('40', '2026-04-30')).rejects.toThrow(/Geçersiz girdi/)
    const approved = await step<Bill>('approve', 'progress-bill', first, users.admin)
    expect(approved.status).toBe('approved')
    await expect(bill('25', '2026-04-30')).rejects.toThrow(/Geçersiz girdi/)
    const second = await bill('40', '2026-04-30')
    expect(second).toMatchObject({ cumulativeAmount: '400000.00', previousAmount: '250000.00', thisAmount: '150000.00' })
    // Sonrası varken önceki hakediş geri alınmaz.
    await expect(step('reopen', 'progress-bill', approved, users.admin)).rejects.toThrow(/son hakedişi/)
    const billed = await step<Bill>('invoice', 'progress-bill', await step<Bill>('approve', 'progress-bill', second, users.admin), users.admin)
    expect(billed.status).toBe('invoiced')
    expect(await net(billed.invoiceId)).toEqual([150000])
    await harness.dispatch('finance.delete-invoice.v1', { id: billed.invoiceId }, companyId)
    await harness.drainOutbox()
    expect(await ask<Bill>('get-progress-bill', { id: second.id })).toMatchObject({ status: 'approved', invoiceId: '' })

    const fixed = await project({ contractAmount: '1000' })
    await expect(bill('10', '2026-03-31', fixed.id)).rejects.toThrow(/Geçersiz girdi/)
  })

  it('kilometre taşı bağlı görev bitince ulaşılır, olay yayımlanır ve faturalanır', async () => {
    const p = await project({ contractAmount: '50000' })
    const work = await task(p.id, 'Teslim')
    const other = await task((await project()).id, 'Başka projenin işi')
    const input = { projectId: p.id, name: 'Kurulum teslimi', dueDate: '2026-04-15', amount: '20000' }
    await expect(run('create-milestone', { ...input, taskId: other.id })).rejects.toThrow(/Geçersiz girdi/)
    const m = await run('create-milestone', { ...input, taskId: work.id })
    await expect(step('invoice', 'milestone', m)).rejects.toThrow(/bu durumda yapılamaz/)
    await run('move-task', { id: work.id, statusId: statuses.BITTI! })
    const reached = await ask<Doc & { reachedOn: string }>('get-milestone', { id: m.id })
    expect(reached.status).toBe('reached')
    expect(reached.reachedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(db<{ payload: string }>("SELECT payload FROM core_outbox WHERE event_name = 'project.milestone-reached.v1'").map((r) => JSON.parse(r.payload))).toEqual([{ milestoneId: m.id, projectId: p.id, name: 'Kurulum teslimi' }])
    expect(db("SELECT id FROM core_notifications WHERE user_id = ? AND kind = 'project.milestone-reached'", users.mert)).toHaveLength(1)
    const invoiced = await step('invoice', 'milestone', reached)
    expect(await net(invoiced.invoiceId)).toEqual([20000])
    // Taslak düğmesi faturaya gider.
    expect((await web.get(`/project/milestones/${m.id}`)).text).toContain(`/finance/invoices/${invoiced.invoiceId}`)
  })

  it('masraf: onaylanınca maliyete girer, kâr yüzdesiyle faturalanır; kârlılık gelir ve maliyeti gösterir', async () => {
    const p = await project({ billingType: 'time_material', budgetAmount: '4000' })
    const expense = (over: Record<string, unknown> = {}) => run('create-expense', { projectId: p.id, spentOn: '2026-03-10', description: 'Uçak bileti', amount: '1000', billable: true, markup: '10', ...over })
    const flight = await step('approve', 'expense', await expense())
    const own = await step('approve', 'expense', await expense({ description: 'Yemek', amount: '200', billable: false }))
    await expense({ description: 'Taslak masraf', amount: '999' })
    await expect(step('invoice', 'expense', own)).rejects.toThrow(/yansıtılmıyor/)
    const inner = await project({ billingType: 'internal' })
    await expect(expense({ projectId: inner.id })).rejects.toThrow(/Geçersiz girdi/)

    const page = await web.get(`/project/billing?projectId=${p.id}`)
    expect(page.text).toContain('Uçak bileti')
    expect(page.text).not.toContain('Yemek')
    expect((await web.post('/project/billing', { projectId: p.id, [`pick_${flight.id}`]: '1', invoiceDate: '2026-03-12' })).status).toBe(303)
    const billed = await ask<Doc>('get-expense', { id: flight.id })
    expect(billed.status).toBe('invoiced')
    expect(await net(billed.invoiceId)).toEqual([1100])
    expect((await ask<unknown[]>('list-profitability', { projectId: p.id }))[0]).toMatchObject({ revenue: '1100.00', expenseCost: '1200.00', timeCost: '0.00', profit: '-100.00', marginPercent: '-9.0', remainingBudget: '2800.00', unbilledAmount: '0.00' })
    expect((await web.get('/project/profitability')).text).toContain('-100,00 TRY')
    await expect(ask('list-profitability', {}, users.mert)).rejects.toThrow()
  })

  it('bağımlılık: döngü ve başka proje reddedilir; öncül bitmeden ardıl başlamaz, ayarla uyarıya döner', async () => {
    const p = await project()
    const [a, b, c] = [
      await task(p.id, 'Analiz', { plannedStart: '2026-03-02', plannedEnd: '2026-03-06' }),
      await task(p.id, 'Geliştirme', { plannedStart: '2026-03-04', plannedEnd: '2026-03-05', assigneeId: users.mert }),
      await task(p.id, 'Test', { plannedStart: '2026-03-05', plannedEnd: '2026-03-06' }),
    ]
    const link = (from: Task, to: Task, lagDays = 0) => run('create-task-link', { fromTaskId: from.id, toTaskId: to.id, lagDays })
    await link(a!, b!)
    await link(b!, c!, 1)
    await expect(link(c!, a!)).rejects.toThrow(/Geçersiz girdi/)
    await expect(link(a!, a!)).rejects.toThrow()
    await expect(link(a!, await task((await project()).id, 'Uzak'))).rejects.toThrow(/Geçersiz girdi/)

    const plan = await ask<{ tasks: Array<{ id: string; conflicts: string[] }> }>('get-project-plan', { projectId: p.id })
    expect(plan.tasks.find((t) => t.id === b!.id)!.conflicts).toEqual([a!.number])
    expect((await web.get(`/project/gantt?projectId=${p.id}`)).text).toContain('2 görev, öncülü bitmeden başlıyor')
    expect((await web.post(`/project/gantt/${p.id}/shift`, {})).status).toBe(303)
    expect(await ask<Task>('get-task', { id: b!.id })).toMatchObject({ plannedStart: '2026-03-07', plannedEnd: '2026-03-08' })
    expect(await ask<Task>('get-task', { id: c!.id })).toMatchObject({ plannedStart: '2026-03-10', plannedEnd: '2026-03-11' })
    expect((await web.get(`/project/gantt?projectId=${p.id}`)).text).not.toContain('öncülü bitmeden başlıyor')

    await expect(run('move-task', { id: b!.id, statusId: statuses.BITTI! })).rejects.toThrow(/öncül görev bitmedi: .*Analiz/)
    await settings({ linkRule: 'warn' })
    await run('move-task', { id: b!.id, statusId: statuses.BITTI! })
    expect(db("SELECT id FROM core_notifications WHERE user_id = ? AND kind = 'project.task-predecessor-open'", users.mert)).toHaveLength(1)
    await settings({ linkRule: 'block' })
  })

  it('ekip gizlilikli projenin kayıtlarını ekip dışındaki görmez', async () => {
    const p = await project({ billingType: 'progress', contractAmount: '1000' })
    const m = await run('create-milestone', { projectId: p.id, name: 'Gizli taş' })
    const e = await run('create-expense', { projectId: p.id, spentOn: '2026-03-10', description: 'Gizli masraf', amount: '10' })
    const b = await run('create-progress-bill', { projectId: p.id, periodEnd: '2026-03-31', progressPercent: '10' })
    for (const [name, id] of [['milestone', m.id], ['expense', e.id], ['progress-bill', b.id]] as const) {
      await expect(ask(`get-${name}`, { id }, users.ece)).rejects.toThrow(/bulunamadı/)
      expect(await ask<Doc>(`get-${name}`, { id }, users.mert)).toMatchObject({ id })
      expect((await ask<Doc[]>(`list-${name}s`, {}, users.ece)).map((d) => d.id)).not.toContain(id)
      expect((await ask<{ rows: Doc[] }>(`page-${name}s`, { grid: { page: 1 } }, users.ece)).rows.map((d) => d.id)).not.toContain(id)
    }
    await expect(ask('get-project-plan', { projectId: p.id }, users.ece)).rejects.toThrow(/bulunamadı/)
  })

  it('kapasite: kalan süre haftalara dağılır, tahmini ve sorumlusu olmayan iş ayrıca sayılır', async () => {
    const p = await project()
    const today = iso(Date.now())
    const monday = addDays(today, 7 - ((new Date(today).getUTCDay() + 6) % 7))
    await task(p.id, 'Büyük iş', { assigneeId: users.mert, estimateHours: '54', plannedStart: monday, plannedEnd: addDays(monday, 4) })
    await task(p.id, 'Tahminsiz', { assigneeId: users.mert })
    const data = await ask<{ unestimated: number; rows: Array<{ userId: string; weeks: Array<{ from: string; load: string; percent: number | null }> }> }>('get-capacity', { date: monday })
    const week = data.rows.find((r) => r.userId === users.mert)!.weeks[0]!
    expect(week).toMatchObject({ from: monday, load: '54' })
    expect(data.unestimated).toBeGreaterThan(0)
    const page = await web.get(`/project/capacity?date=${monday}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('54 / ')
    await expect(ask('get-capacity', {}, users.mert)).rejects.toThrow()
  })

  it('kabul 4: hizmet satırlı sipariş onaylanınca ayar açıksa bir proje açılır', async () => {
    const q = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId, users.admin)
    const product = async (code: string, type: string) => {
      const p = await q<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { code, name: code, type, uomCode: 'C62' })
      await q('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
      return p.variants[0]!.id
    }
    const [service, goods] = [await product('DANISMANLIK', 'service'), await product('KABLO', 'stockable')]
    const order = async (lines: unknown[]) => {
      const o = await q<Doc>('sales.create-order.v1', { customerId: customer, lines })
      const { number } = await q<{ number: string }>('sales.confirm-order.v1', { id: o.id, version: o.version })
      await harness.drainOutbox()
      return number
    }
    const opened = async (number: string) => (await ask<Array<Doc & { salesOrderRef: string; contractAmount: string; partnerId: string; billingType: string }>>('list-projects')).filter((p) => p.salesOrderRef === number)
    const lines = [{ variantId: service, qty: '2', unitPrice: '5000' }, { variantId: goods, qty: '1', unitPrice: '300' }]
    expect(await opened(await order(lines))).toEqual([])
    await settings({ projectFromOrder: true })
    expect(await opened(await order([lines[1]]))).toEqual([])
    const found = await opened(await order(lines))
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ partnerId: customer, billingType: 'fixed', contractAmount: '10000.00', status: 'draft' })
    // Bedel siparişten faturalanır; projeden ikinci kez faturalanmaz.
    const m = await run('create-milestone', { projectId: found[0]!.id, name: 'Teslim', amount: '10000' })
    await expect(step('invoice', 'milestone', await step('reach', 'milestone', m))).rejects.toThrow(/satış siparişinden/)
    expect((await ask<unknown[]>('list-profitability', { projectId: found[0]!.id }))[0]).toMatchObject({ revenue: '0.00' })
  })

  it('ekranlar açılır', async () => {
    for (const path of ['workspace', 'gantt', 'capacity', 'profitability', 'billing', 'task-links', 'milestones', 'progress-bills', 'expenses', 'expenses/reports/summary', 'milestones/new', 'progress-bills/new', 'expenses/new', 'task-links/new', 'settings'])
      expect([path, (await web.get(`/project/${path}`)).status]).toEqual([path, 200])
  })
})
