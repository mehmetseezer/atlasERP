/** Proje · Çalışma alanı: kişinin işleri, bekleyen onaylar, bütçesi dolan projeler ve bağlantılar. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetTimesheetWeek, ListBillableTime, ListMilestones, ListPendingTimesheets, ListProjectBudgets, ListProjects, ListTaskStatuses, ListTasks } from '../../../contracts/index.ts'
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
  const tiles: Tile[] = []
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
    tiles.push({ title: __('Açık görevlerim'), value: String(mine.length), icon: 'ti ti-checklist', href: `${ctx.url('tasks.board')}?mine=1`, ...(late ? { color: 'amber' } : {}) })
  }
  if (time && writes && ctx.userId) {
    const week = await ctx.queries.ask(GetTimesheetWeek, {})
    tiles.push({ title: __('Bu hafta yazdığım'), value: hourText(week.total), suffix: __('saat'), icon: 'ti ti-clock', href: ctx.url('timesheets.week') })
  }
  if (approves) {
    const waiting = (await ctx.queries.ask(ListPendingTimesheets, {})).length
    tiles.push({ title: __('Onayımı bekleyen zaman'), value: String(waiting), icon: 'ti ti-hourglass', href: ctx.url('timesheets.approvals'), ...(waiting ? { color: 'amber' } : {}) })
  }
  if (invoices) tiles.push({ title: __('Faturalanacak zaman'), value: String((await ctx.queries.ask(ListBillableTime, {})).length), icon: 'ti ti-file-invoice', href: ctx.url('billing.index') })
  if (projects) {
    const active = (await ctx.queries.ask(ListProjects, {})).filter((p) => p.status === 'active').length
    tiles.push({ title: __('Süren projeler'), value: String(active), icon: 'ti ti-briefcase', href: ctx.url('projects.board') })
  }
  if (reports && projects) {
    const over = (await ctx.queries.ask(ListProjectBudgets, {})).filter((b) => b.status !== 'done' && b.status !== 'cancelled' && Math.max(b.hoursPercent ?? 0, b.amountPercent ?? 0) >= 100).length
    tiles.push({ title: __('Bütçesi dolan projeler'), value: String(over), icon: 'ti ti-alert-triangle', href: ctx.url('budgets.index'), ...(over ? { color: 'rose' } : {}) })
  }
  if (projects) links.push({ label: __('Projeler'), href: ctx.url('projects.index') })
  if (tasks) links.push({ label: __('Görevler'), href: ctx.url('tasks.index') }, { label: __('Görev panosu'), href: ctx.url('tasks.board') })
  if (time) links.push({ label: __('Zaman kayıtları'), href: ctx.url('timesheets.index') })
  if (members) links.push({ label: __('Ekip ve ücretler'), href: ctx.url('members.index') })
  if (taskStatuses) links.push({ label: __('Görev durumları'), href: ctx.url('task-statuses.index') })
  if (await ctx.can('project.overview-page.read')) links.push({ label: __('Proje özeti'), href: ctx.url('pages.overview') })
  if (tasks) links.push({ label: __('Zaman çizelgesi (Gantt)'), href: ctx.url('gantt.index') })
  if (await ctx.can('project.milestone.read')) {
    const waiting = (await ctx.queries.ask(ListMilestones, {})).filter((m) => m.status === 'reached' && m.amount !== null).length
    tiles.push({ title: __('Fatura bekleyen kilometre taşı'), value: String(waiting), icon: 'ti ti-flag', href: ctx.url('milestones.index'), ...(waiting ? { color: 'amber' } : {}) })
    links.push({ label: __('Kilometre taşları'), href: ctx.url('milestones.index') })
  }
  if (await ctx.can('project.progress-bill.read')) links.push({ label: __('Hakedişler'), href: ctx.url('progress-bills.index') })
  if (await ctx.can('project.expense.read')) links.push({ label: __('Proje masrafları'), href: ctx.url('expenses.index') })
  if (await ctx.can('project.capacity.read')) links.push({ label: __('Kapasite ve doluluk'), href: ctx.url('capacity.index') })
  if (await ctx.can('project.cost.read')) links.push({ label: __('Kârlılık'), href: ctx.url('profitability.index') })
  // atlas:tiles
  return respond.view('project::workspace', {
    charts: (await ctx.can('project.task.report')) ? ctx.url('tasks.report-summary') : '',
    tiles,
    mine: mine.slice(0, MY_TASKS),
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}
