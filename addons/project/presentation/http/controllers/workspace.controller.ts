/** Proje · Çalışma alanı: kişinin işleri, bekleyen onaylar, bütçesi dolan projeler ve bağlantılar. */
import { localDate, respond, workspaceList, type HttpRequestContext, type HttpResponse, type WorkspaceTile } from '@atlas/sdk'
import { GetTimesheetWeek, ListBillableTime, ListMilestones, ListPendingTimesheets, ListProjectBudgets, ListTaskStatuses, ListTasks } from '../../../contracts/index.ts'
import { dmy, hourText, projectNames } from '../time-view.ts'
// atlas:imports


/** Bana atanan, bitmemiş görevler; terminine göre */
async function myTasks(ctx: HttpRequestContext) {
  const [tasks, statuses, project] = await Promise.all([ctx.queries.ask(ListTasks, {}), ctx.queries.ask(ListTaskStatuses, {}), projectNames(ctx)])
  const done = new Set(statuses.filter((s) => s.isDone).map((s) => s.id))
  const status = new Map(statuses.map((s) => [s.id, s.name]))
  const today = localDate(new Date())
  return tasks
    .filter((t) => t.assigneeId === ctx.userId && !done.has(t.statusId ?? ''))
    .sort((a, b) => (a.plannedEnd ?? '9').localeCompare(b.plannedEnd ?? '9'))
    .map((t) => ({ href: ctx.url('tasks.show', { id: t.id }), name: `${t.number} ${t.name}`, project: project(t.projectId), status: status.get(t.statusId ?? '') ?? '', due: dmy(t.plannedEnd), late: !!t.plannedEnd && t.plannedEnd < today }))
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const links: Array<{ label: string; href: string }> = []
  const [projects, tasks, taskStatuses, members, time, writes, approves, invoices, reports] = await Promise.all([
    ctx.can('project.project.read'),
    ctx.can('project.task.read'),
    ctx.can('project.task-status.read'),
    ctx.can('project.member.read'),
    ctx.can('project.timesheet.read'),
    ctx.can('project.timesheet.create'),
    ctx.can('project.timesheet.approve'),
    ctx.can('project.timesheet.invoice'),
    ctx.can('project.project.report'),
  ])
  const mine = tasks && taskStatuses ? await myTasks(ctx) : []
  if (tasks) {
    const late = mine.filter((t) => t.late).length
    tiles.push({ title: 'Açık görevlerim', value: String(mine.length), icon: 'ti ti-checklist', href: '#mine', ...(late ? { color: 'amber' } : {}) })
  }
  if (time && writes && ctx.userId) {
    const week = await ctx.queries.ask(GetTimesheetWeek, {})
    tiles.push({ title: 'Bu hafta yazdığım', value: hourText(week.total), suffix: 'saat', icon: 'ti ti-clock', href: ctx.url('timesheets.week') })
  }
  if (approves) {
    const waiting = (await ctx.queries.ask(ListPendingTimesheets, {})).length
    tiles.push({ title: 'Onayımı bekleyen zaman', value: String(waiting), icon: 'ti ti-hourglass', href: ctx.url('timesheets.approvals'), ...(waiting ? { color: 'amber' } : {}) })
  }
  if (invoices) tiles.push({ title: 'Faturalanacak zaman', value: String((await ctx.queries.ask(ListBillableTime, {})).length), icon: 'ti ti-file-invoice', href: ctx.url('billing.index') })
  if (reports && projects) {
    const over = (await ctx.queries.ask(ListProjectBudgets, {})).filter((b) => b.status !== 'done' && b.status !== 'cancelled' && Math.max(b.hoursPercent ?? 0, b.amountPercent ?? 0) >= 100).length
    tiles.push({ title: 'Bütçesi dolan projeler', value: String(over), icon: 'ti ti-alert-triangle', href: ctx.url('budgets.index'), ...(over ? { color: 'rose' } : {}) })
  }
  if (projects) links.push({ label: 'Projeler', href: ctx.url('projects.index') })
  if (tasks) links.push({ label: 'Görevler', href: ctx.url('tasks.index') }, { label: 'Görev panosu', href: ctx.url('tasks.board') })
  if (time) links.push({ label: 'Zaman kayıtları', href: ctx.url('timesheets.index') })
  if (members) links.push({ label: 'Ekip ve ücretler', href: ctx.url('members.index') })
  if (taskStatuses) links.push({ label: 'Görev durumları', href: ctx.url('task-statuses.index') })
  if (await ctx.can('project.overview-page.read')) links.push({ label: 'Proje özeti', href: ctx.url('pages.overview') })
  if (tasks) links.push({ label: 'Zaman çizelgesi (Gantt)', href: ctx.url('gantt.index') })
  if (await ctx.can('project.milestone.read')) {
    const waiting = (await ctx.queries.ask(ListMilestones, {})).filter((m) => m.status === 'reached' && m.amount !== null).length
    tiles.push({ title: 'Fatura bekleyen kilometre taşı', value: String(waiting), icon: 'ti ti-flag', href: ctx.url('milestones.index'), ...(waiting ? { color: 'amber' } : {}) })
    links.push({ label: 'Kilometre taşları', href: ctx.url('milestones.index') })
  }
  if (await ctx.can('project.progress-bill.read')) links.push({ label: 'Hakedişler', href: ctx.url('progress-bills.index') })
  if (await ctx.can('project.expense.read')) links.push({ label: 'Proje masrafları', href: ctx.url('expenses.index') })
  if (await ctx.can('project.capacity.read')) links.push({ label: 'Kapasite ve doluluk', href: ctx.url('capacity.index') })
  if (await ctx.can('project.cost.read')) links.push({ label: 'Kârlılık', href: ctx.url('profitability.index') })
  // atlas:tiles
  return respond.view('project::workspace', {
    workspace: {
      title: 'Proje',
      groups: [
        {
          caption: 'Kayıt',
          items: [
            ...((await ctx.can('project.project.create')) ? [{ text: 'Yeni proje', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('projects.new') }] : []),
            ...(writes ? [{ text: 'Zaman yaz', icon: 'ti ti-clock', href: ctx.url('timesheets.week') }] : []),
          ],
        },
      ],
      tiles,
      lists: tasks
        ? [
            workspaceList(
              'mine',
              'Görevlerim',
              ['Görev', 'Proje', 'Durum', 'Termin'],
              mine,
              (t) => ({ href: t.href, cells: [t.name, t.project, t.status, t.late ? { text: `${t.due} gecikti`, badge: 'danger' } : t.due] }),
              { more: `${ctx.url('tasks.board')}?mine=1`, empty: 'Size atanmış açık görev yok.' }
            ),
          ]
        : [],
      charts: (await ctx.can('project.task.report')) ? ctx.url('tasks.report-summary') : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
