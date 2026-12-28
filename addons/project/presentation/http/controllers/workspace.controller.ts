/** Proje · Çalışma alanı: günün başlangıcı. Yönetici ilgilenmesi gereken projeleri, ekip üyesi kendi işini burada görür. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetTimesheetWeek, ListPendingTimesheets, ListProjectHealth, ListProjects, ListTaskStatuses, ListTasks, type ProjectDto, type ProjectHealthDto } from '../../../contracts/index.ts'
import { healthBadge, signalRights, todosOf } from '../signals.ts'
import { dmy, hourText, projectNames } from '../time-view.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
  suffix?: string
}
const MY_TASKS = 10
const MAX_TODOS = 8
const MAX_PROJECTS = 10
const TONES = ['danger', 'warning', 'info']

/** Bana atanan, bitmemiş görevler; terminine göre */
async function myTasks(ctx: HttpRequestContext, projects: readonly ProjectDto[]) {
  const [tasks, statuses, project, canUpdate, canWrite] = await Promise.all([ctx.queries.ask(ListTasks, {}), ctx.queries.ask(ListTaskStatuses, {}), projectNames(ctx), ctx.can('project.task.update'), ctx.can('project.timesheet.create')])
  const done = new Set(statuses.filter((s) => s.isDone).map((s) => s.id))
  const status = new Map(statuses.map((s) => [s.id, s.name]))
  const closed = new Set(projects.filter((p) => p.status === 'done' || p.status === 'cancelled').map((p) => p.id))
  const today = localDate(new Date())
  // Projenin kendi durumları varsa iş onlardan biriyle biter.
  const finish = (projectId: string) => {
    const own = statuses.filter((s) => s.projectId === projectId)
    return (own.length ? own : statuses.filter((s) => !s.projectId)).find((s) => s.isDone)?.id ?? ''
  }
  return tasks
    .filter((t) => t.assigneeId === ctx.userId && !done.has(t.statusId ?? '') && !closed.has(t.projectId))
    .sort((a, b) => (a.plannedEnd ?? '9').localeCompare(b.plannedEnd ?? '9'))
    .map((t) => ({
      href: ctx.url('tasks.show', { id: t.id }),
      name: `${t.number} ${t.name}`,
      project: project(t.projectId),
      projectHref: ctx.url('projects.show', { id: t.projectId }),
      status: status.get(t.statusId ?? '') ?? '',
      due: dmy(t.plannedEnd),
      late: !!t.plannedEnd && t.plannedEnd < today,
      time: canWrite ? `${ctx.url('timesheets.new')}?projectId=${t.projectId}&taskId=${t.id}` : '',
      finish: canUpdate && finish(t.projectId) ? { url: ctx.url('tasks.set-status', { id: t.id }), statusId: finish(t.projectId) } : null,
    }))
}

/** Yönettiğim projelerin konuları; proje yönetmeyip rapor görebilen kişi bütün projelerinkini görür. */
async function attention(ctx: HttpRequestContext, projects: readonly ProjectDto[], health: ReadonlyMap<string, ProjectHealthDto>) {
  const [rights, reports] = await Promise.all([signalRights(ctx), ctx.can('project.project.report')])
  const managed = projects.filter((p) => p.managerUserId === ctx.userId)
  const watched = managed.length ? managed : reports ? projects : []
  return watched
    .flatMap((p) => {
      const h = health.get(p.id)
      if (!h) return []
      const href = ctx.url('projects.show', { id: p.id })
      const missing = h.setup.filter((s) => !s.done).length
      const draft = p.status === 'draft' ? [{ tone: 'info' as const, title: missing ? __('Hazırlıkta {missing} adım eksik', { missing }) : __('Başlatmaya hazır'), detail: '', action: { text: missing ? __('Hazırlığı tamamla') : __('Projeyi aç'), href } }] : []
      const todos = [...draft, ...todosOf(ctx, p, h, rights)]
      return todos.map((t) => ({ ...t, detail: [`${p.code} · ${p.name}`, t.detail].filter(Boolean).join(' · ') }))
    })
    .sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone))
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [seesProjects, creates, seesTasks, seesStatuses, writes, approves, invoices, seesCapacity, seesCost] = await Promise.all(
    ['project.project.read', 'project.project.create', 'project.task.read', 'project.task-status.read', 'project.timesheet.create', 'project.timesheet.approve', 'project.timesheet.invoice', 'project.capacity.read', 'project.cost.read'].map((p) => ctx.can(p))
  )
  const projects = seesProjects ? await ctx.queries.ask(ListProjects, {}) : []
  const health = new Map(projects.length ? (await ctx.queries.ask(ListProjectHealth, {})).map((h) => [h.projectId, h]) : [])
  const mine = seesTasks && seesStatuses ? await myTasks(ctx, projects) : []
  const todos = await attention(ctx, projects, health)

  const tiles: Tile[] = []
  // Modül Oluşturucu ile eklenen kayıt türlerinin bağlantıları; modülün kendi sayfaları menüdedir.
  const links: Array<{ label: string; href: string }> = []
  if (seesTasks) tiles.push({ title: __('Açık görevlerim'), value: String(mine.length), icon: 'ti ti-checklist', href: `${ctx.url('tasks.board')}?mine=1`, ...(mine.some((t) => t.late) ? { color: 'amber' } : {}) })
  if (writes && ctx.userId) tiles.push({ title: __('Bu hafta yazdığım'), value: hourText((await ctx.queries.ask(GetTimesheetWeek, {})).total), suffix: __('saat'), icon: 'ti ti-clock', href: ctx.url('timesheets.week') })
  if (approves) {
    const waiting = (await ctx.queries.ask(ListPendingTimesheets, {})).length
    tiles.push({ title: __('Onayımı bekleyen zaman'), value: String(waiting), icon: 'ti ti-hourglass', href: ctx.url('timesheets.approvals'), ...(waiting ? { color: 'amber' } : {}) })
  }
  if (invoices) tiles.push({ title: __('Faturalanacak proje'), value: String([...health.values()].filter((h) => h.signals.some((s) => s.code === 'ready-to-invoice')).length), icon: 'ti ti-file-invoice', href: ctx.url('billing.index') })
  // atlas:tiles

  const today = localDate(new Date())
  const running = projects.filter((p) => p.status === 'active' || p.status === 'on_hold')
  const actions = [
    ...(creates ? [{ caption: __('Kayıt'), items: [{ text: __('Yeni proje'), icon: 'ti ti-plus', variant: 'primary', href: ctx.url('projects.new') }] }] : []),
    ...(writes ? [{ caption: __('Zaman'), items: [{ text: __('Haftalık çizelge'), icon: 'ti ti-calendar-time', href: ctx.url('timesheets.week') }] }] : []),
    ...(seesTasks || seesCapacity || seesCost
      ? [
          {
            caption: __('Görünüm'),
            items: [
              ...(seesTasks ? [{ text: __('Proje takvimi'), icon: 'ti ti-timeline', href: ctx.url('gantt.index') }] : []),
              ...(seesCapacity ? [{ text: __('Kapasite ve doluluk'), icon: 'ti ti-users-group', href: ctx.url('capacity.index') }] : []),
              ...(seesCost ? [{ text: __('Kârlılık'), icon: 'ti ti-chart-line', href: ctx.url('profitability.index') }] : []),
            ],
          },
        ]
      : []),
  ]
  return respond.view('project::workspace', {
    actions,
    tiles,
    seesProjects,
    todos: todos.slice(0, MAX_TODOS),
    moreTodos: Math.max(0, todos.length - MAX_TODOS),
    mine: mine.slice(0, MY_TASKS),
    moreTasks: Math.max(0, mine.length - MY_TASKS),
    empty: !!seesProjects && !projects.length,
    create: creates ? ctx.url('projects.new') : '',
    running: running
      .sort((a, b) => (a.endDate ?? '9').localeCompare(b.endDate ?? '9'))
      .slice(0, MAX_PROJECTS)
      .map((p) => {
        const h = health.get(p.id)
        const percents = [h?.budget.hoursPercent, h?.budget.amountPercent].filter((x) => typeof x === 'number')
        return { href: ctx.url('projects.show', { id: p.id }), name: `${p.code} · ${p.name}`, progress: h?.progressPercent ?? null, budget: percents.length ? Math.max(...percents) : null, end: dmy(p.endDate), late: !!p.endDate && p.endDate < today, health: healthBadge(p, h) }
      }),
    others: links.length ? [{ title: __('Kayıtlar'), links }] : [],
    links: { projects: ctx.url('projects.index'), tasks: `${ctx.url('tasks.board')}?mine=1` },
  })
}
