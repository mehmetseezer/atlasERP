/** Projenin baştan sona akışı ekranlardan: hazırlık, plan kopyalama, görev, zaman, onay, fatura ve kapanış (ADR-0067). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Personel-Parola-1'

interface Doc {
  id: string
  version: number
  status: string
}
interface Task extends Doc {
  name: string
  projectId: string
  parentId: string | null
  assigneeId: string | null
  statusId: string
  plannedStart: string | null
  plannedEnd: string | null
}
interface Health {
  projectId: string
  signals: Array<{ code: string }>
  setup: Array<{ id: string; done: boolean }>
  progressPercent: number | null
  contract: { invoiced: string; ready: string; remaining: string; unplanned: string } | null
}

describe('Proje · baştan sona akış', () => {
  let harness: HttpHarness
  let companyId: string
  let customer: string
  let web: ReturnType<HttpHarness['client']>
  let can: ReturnType<HttpHarness['client']>
  let statuses: Record<string, string>
  const users: Record<string, string> = {}
  let next = 0

  const run = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`project.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`project.${name}.v1`, input, companyId, user)
  const project = (over: Record<string, unknown> = {}) => {
    const code = `A-${++next}`
    return run('create-project', { code, name: `Akış ${next}`, partnerId: customer, billingType: 'time_material', managerUserId: users.mert, privacy: 'team', currencyCode: 'TRY', hourlyRate: '1000', ...over })
  }
  const health = async (id: string) => (await ask<Health[]>('list-project-health', { ids: [id] }))[0]!
  const tasksOf = async (id: string) => (await ask<Task[]>('list-tasks')).filter((t) => t.projectId === id)
  const get = async (path: string, client = web) => {
    const page = await client.get(`/project/${path}`)
    expect(page.status, path).toBe(200)
    return page.text
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'project'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Teknoloji A.Ş.' }, admin: { name: 'Yönetici', ...ADMIN } })).companyId
    const role = async (name: string, permissions: string[]) => {
      const email = `${name}@acme.test`
      const { id } = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: `Rol ${name}`, permissions }, companyId)
      await harness.dispatch('base.create-user.v1', { name, email, password: PASSWORD, roleIds: [id] }, companyId)
      const all = await harness.query<Array<{ id: string; email: string }>>('base.list-users.v1', {}, companyId)
      users[name] = all.find((u) => u.email === email)!.id
    }
    const member = ['project.workspace.read', 'project.project.read', 'project.member.read', 'project.task.read', 'project.task.update', 'project.task-status.read', 'project.timesheet.read', 'project.timesheet.create', 'project.timesheet.submit']
    await role('can', member)
    await role('mert', [...member, 'project.timesheet.approve', 'project.project.close'])
    const taxOfficeId = (await harness.query<Array<{ id: string }>>('base.list-tax-offices.v1', {}, companyId))[0]!.id
    const partner = await harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['customer'] }, companyId)
    customer = await withInvoiceAddress(harness, companyId, partner.id)
    await run('load-default-task-statuses', {})
    statuses = Object.fromEntries((await ask<Array<{ code: string; id: string }>>('list-task-statuses')).map((s) => [s.code, s.id]))
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
    can = harness.client()
    await can.login('can@acme.test', PASSWORD)
    await can.get('/')
  }, 60_000)
  afterAll(() => harness?.close())

  it('hazırlık adımları tamamlandıkça işaretlenir; hızlı ekleme projenin sekmesine döner', async () => {
    const p = await project()
    const page = await get(`projects/${p.id}`)
    for (const text of ['Projeyi başlatmaya hazırlayın', 'Ekibi kurun', 'İşi görevlere bölün', 'Projeyi başlat']) expect(page).toContain(text)
    const member = await web.post('/project/members', { projectId: p.id, userId: users.can!, role: 'Analist', back: 'project' })
    expect(member.headers.get('location')).toBe(`/project/projects/${p.id}/team?saved=1`)
    const task = await web.post('/project/tasks', { projectId: p.id, name: 'Analiz', priority: 'normal', billable: 'true', assigneeId: users.can!, plannedEnd: '2030-01-10', back: 'project' })
    expect(task.headers.get('location')).toBe(`/project/projects/${p.id}/tasks?saved=1`)
    expect((await health(p.id)).setup.filter((s) => !s.done).map((s) => s.id)).toEqual(['budget'])
    expect((await web.post(`/project/projects/${p.id}/start`, { version: String(p.version) })).status).toBe(303)
    expect(await get(`projects/${p.id}`)).toContain('Sırada ne var')
    // Eksik form alanları kaybetmeden tam formda gösterilir.
    const bad = await web.post('/project/tasks', { projectId: p.id, name: '', priority: 'normal', back: 'project' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('name="back" value="project"')
  })

  it('plan kopyalama: görevler, bağımlılık, kilometre taşı ve ekip gelir; tarihler kayar; dolu projeye kopyalanmaz', async () => {
    const from = await project({ billingType: 'fixed', contractAmount: '1000', startDate: '2026-01-05' })
    await run('create-member', { projectId: from.id, userId: users.can, role: 'Uzman' })
    const root = await run<Task>('create-task', { projectId: from.id, name: 'Kurulum', priority: 'normal', plannedStart: '2026-01-05', plannedEnd: '2026-01-09' })
    const child = await run<Task>('create-task', { projectId: from.id, name: 'Sunucu', priority: 'normal', parentId: root.id })
    const later = await run<Task>('create-task', { projectId: from.id, name: 'Test', priority: 'normal', plannedStart: '2026-01-12' })
    await run('create-task-link', { fromTaskId: root.id, toTaskId: later.id, lagDays: 2 })
    await run('create-milestone', { projectId: from.id, name: 'Teslim', dueDate: '2026-01-20', amount: '1000' })

    const to = await project({ billingType: 'fixed', contractAmount: '1000', startDate: '2026-02-04' })
    expect(await get(`projects/${to.id}/tasks`)).toContain('Benzer bir projeden başlayın')
    const copied = await web.post(`/project/projects/${to.id}/copy-plan`, { fromProjectId: from.id, team: '1' })
    expect(copied.headers.get('location')).toBe(`/project/projects/${to.id}/tasks?copied=3`)
    const tasks = await tasksOf(to.id)
    const by = (name: string) => tasks.find((t) => t.name === name)!
    expect(by('Kurulum')).toMatchObject({ plannedStart: '2026-02-04', plannedEnd: '2026-02-08', statusId: statuses.YAPILACAK })
    expect(by('Sunucu').parentId).toBe(by('Kurulum').id)
    expect(child.projectId).toBe(from.id)
    const plan = await ask<{ links: Array<{ fromTaskId: string; toTaskId: string; lagDays: number }>; milestones: Array<{ name: string; dueDate: string }> }>('get-project-plan', { projectId: to.id })
    expect(plan.links).toMatchObject([{ fromTaskId: by('Kurulum').id, toTaskId: by('Test').id, lagDays: 2 }])
    expect(plan.milestones).toMatchObject([{ name: 'Teslim', dueDate: '2026-02-19' }])
    expect((await ask<Array<{ projectId: string; userId: string }>>('list-members')).filter((m) => m.projectId === to.id).map((m) => m.userId)).toEqual([users.can])
    expect((await web.post(`/project/projects/${to.id}/copy-plan`, { fromProjectId: from.id })).status).toBe(422)
    expect((await web.post(`/project/projects/${(await project()).id}/copy-plan`, { fromProjectId: '' })).status).toBe(422)
  })

  it('ekip üyesinin günü: görev çalışma alanında, haftalık çizelgede; biten görev listeden düşer', async () => {
    const p = await project()
    await run('create-member', { projectId: p.id, userId: users.can })
    await run('start-project', { id: p.id, version: p.version })
    const task = await run<Task>('create-task', { projectId: p.id, name: 'Rapor ekranı', priority: 'normal', assigneeId: users.can, plannedStart: '2026-03-02' })
    expect(await get('workspace', can)).toContain('Rapor ekranı')
    const week = await ask<{ rows: Array<{ taskId: string | null; total: string }> }>('get-timesheet-week', { date: '2026-03-02' }, users.can)
    expect(week.rows).toContainEqual(expect.objectContaining({ taskId: task.id, total: '0' }))
    const done = await can.post(`/project/tasks/${task.id}/status`, { statusId: statuses.BITTI!, back: 'workspace' })
    expect(done.headers.get('location')).toBe('/project/workspace')
    expect(await get('workspace', can)).not.toContain('Rapor ekranı')
    // Atanan kişinin adını göremeyen üye işi "atanmadı" diye görmez.
    await run('create-task', { projectId: p.id, name: 'Başkasının işi', priority: 'normal', assigneeId: users.mert })
    expect(await get(`projects/${p.id}/tasks`, can)).toContain('Adı görüntülenemeyen kişi')
  })

  it('zaman onayından faturaya ve kapanışa', async () => {
    const p = await project()
    await run('create-member', { projectId: p.id, userId: users.can })
    const started = await run('start-project', { id: p.id, version: p.version })
    const sheet = await run('create-timesheet', { projectId: p.id, userId: users.can, workDate: '2026-04-01', hours: '4', billable: true }, users.can)
    await run('submit-timesheet', { id: sheet.id, version: sheet.version }, users.can)
    expect(await get(`projects/${p.id}`)).toContain('1 zaman kaydı onay bekliyor')

    // Onaylanmamış zaman kapanışı engeller; ret sayfada görünür.
    expect(await get(`projects/${p.id}/close`)).toContain('1 zaman kaydı onaylanmadı')
    const refused = await web.post(`/project/projects/${p.id}/close`, { version: String(started.version) })
    expect(refused.status).toBe(422)
    expect(refused.text).toContain('Kapatmadan önce')

    const mert = harness.client()
    await mert.login('mert@acme.test', PASSWORD)
    await mert.get('/')
    expect(await get(`projects/${p.id}/time`, mert)).toContain(`pick_${sheet.id}`)
    const approved = await mert.post('/project/timesheets/approvals', { projectId: p.id, [`pick_${sheet.id}`]: '1' })
    expect(approved.headers.get('location')).toBe(`/project/projects/${p.id}/time?saved=approve&count=1`)
    expect(await get(`projects/${p.id}`)).toContain('4.000,00 TRY faturalanabilir')
    // Fatura, onu kesemeyen ekip üyesinin işi değildir.
    expect(await get(`projects/${p.id}`, can)).not.toContain('faturalanabilir')
    expect(await get('billing')).toContain(`/project/billing?projectId=${p.id}`)
    expect((await web.post('/project/billing', { projectId: p.id, [`pick_${sheet.id}`]: '1', invoiceDate: '2026-04-30' })).status).toBe(303)
    expect(await get('billing')).not.toContain(`/project/billing?projectId=${p.id}`)

    expect((await web.post(`/project/projects/${p.id}/close`, {})).status).toBe(303)
    expect(await get(`projects/${p.id}`)).toContain('Proje kapandı')
    for (const tab of ['tasks', 'plan', 'team', 'time', 'billing', 'details']) await get(`projects/${p.id}/${tab}`)
  })

  it('sabit fiyat: sözleşmenin plansız kısmı uyarılır; kilometre taşı sekmeden ulaşılır', async () => {
    const p = await project({ billingType: 'fixed', contractAmount: '1000' })
    await run('start-project', { id: p.id, version: p.version })
    const added = await web.post('/project/milestones', { projectId: p.id, name: 'Kabul', amount: '600', back: 'project' })
    expect(added.headers.get('location')).toBe(`/project/projects/${p.id}/billing?saved=1`)
    expect((await health(p.id)).contract).toMatchObject({ unplanned: '400.00', remaining: '1000.00' })
    expect(await get(`projects/${p.id}/billing`)).toContain('400,00 TRY')
    const [m] = (await ask<Array<Doc & { projectId: string }>>('list-milestones')).filter((x) => x.projectId === p.id)
    const reached = await web.post(`/project/milestones/${m!.id}/reach`, { version: String(m!.version), back: 'project' })
    expect(reached.headers.get('location')).toBe(`/project/projects/${p.id}/billing?saved=1`)
    expect((await health(p.id)).contract).toMatchObject({ ready: '600.00' })
  })

  it('ekip gizlilikli proje: üye olmayan sekmeleri açamaz, sağlığını göremez', async () => {
    const p = await project()
    for (const path of ['', '/tasks', '/plan', '/team', '/time', '/billing', '/details']) expect((await can.get(`/project/projects/${p.id}${path}`)).status, path).toBe(404)
    expect(await ask('list-project-health', { ids: [p.id] }, users.can)).toEqual([])
    expect((await web.get(`/project/gantt?projectId=${p.id}`)).headers.get('location')).toBe(`/project/projects/${p.id}/plan`)
  })
})
