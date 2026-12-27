/** Proje · Zaman çizelgesi (Gantt), kapasite ve kârlılık ekranları. */
import { __, translated, decimalText } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetCapacity, GetProjectPlan, ListProfitability, ListProjects, MilestoneMachine, ProjectMachine, ShiftProjectPlan, type ProjectPlanDto } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { dmy, hourText, moneyText, personNames } from '../time-view.ts'

const DAY = 86_400_000
const addDays = (date: string, by: number) => new Date(Date.parse(date) + by * DAY).toISOString().slice(0, 10)
const between = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY)
const monday = (date: string) => addDays(date, -((new Date(date).getUTCDay() + 6) % 7))
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && addDays(v, 0) === v
const isClosed = (status: string) => status === 'done' || status === 'cancelled'
const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toLocaleUpperCase('tr-TR')).join('')
const MONTHS = translated(['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'])
const COLORS = { task: '#0f6cbd', late: '#c50f1f', done: '#107c10', milestone: '#8764b8' } as const
/** Çizelgede en çok bu kadar sütun; plan uzunsa sütunlar birkaç haftayı kapsar. */
const COLUMNS = 16

function chart(ctx: HttpRequestContext, plan: ProjectPlanDto, person: (id: string | null) => string) {
  const today = localDate(new Date())
  const bars = plan.tasks.flatMap((t) => (t.start || t.end ? [{ ...t, from: (t.start ?? t.end)!, to: (t.end ?? t.start)! }] : []))
  const flags = plan.milestones.flatMap((m) => (m.dueDate ? [{ ...m, dueDate: m.dueDate }] : []))
  const dates = [...bars.flatMap((b) => [b.from, b.to]), ...flags.map((f) => f.dueDate)].sort()
  const first = monday(dates[0] ?? today)
  const weeks = Math.max(4, Math.ceil((between(first, dates.at(-1) ?? today) + 1) / 7))
  const step = Math.ceil(weeks / COLUMNS)
  const columns = Array.from({ length: Math.ceil(weeks / step) }, (_, i) => addDays(first, i * step * 7))
  const total = columns.length * step * 7
  const percent = (days: number) => Math.round((days / total) * 10_000) / 100
  const todayAt = between(first, today)
  const late = (b: (typeof bars)[number]) => !b.done && b.to < today
  const tasks = bars.map((b) => ({
    title: `${b.number} ${b.name}`,
    href: ctx.url('tasks.show', { id: b.id }),
    subtitle: b.conflicts.length ? __('Öncülü bitmeden başlıyor: {conflicts}', { conflicts: b.conflicts.join(', ') }) : '',
    dateLabel: `${dmy(b.from)} - ${dmy(b.to)}`,
    isOverdue: late(b),
    initials: initials(person(b.assigneeId)),
    ownerName: person(b.assigneeId),
    leftPercent: percent(between(first, b.from)),
    widthPercent: percent(between(b.from, b.to) + 1),
    progressPercent: b.progressPercent,
    barColor: b.conflicts.length || late(b) ? COLORS.late : b.done ? COLORS.done : COLORS.task,
  }))
  const milestones = flags.map((m) => ({
    title: m.name,
    href: ctx.url('milestones.show', { id: m.id }),
    subtitle: MilestoneMachine.states.find((s) => s.id === m.status)?.label ?? '',
    dateLabel: dmy(m.dueDate),
    isOverdue: m.status === 'planned' && m.dueDate < today,
    leftPercent: percent(between(first, m.dueDate)),
    widthPercent: percent(1),
    progressPercent: m.status === 'planned' ? 0 : 100,
    barColor: COLORS.milestone,
  }))
  return {
    leftHeader: __('Görev'),
    columns: columns.map((c) => ({ label: `${Number(c.slice(8))} ${MONTHS[Number(c.slice(5, 7)) - 1]}`, subLabel: c.slice(0, 4), isToday: today >= c && today < addDays(c, step * 7) })),
    groups: [
      { label: __('Görevler'), dotHex: COLORS.task, items: tasks },
      { label: __('Kilometre taşları'), dotHex: COLORS.milestone, items: milestones },
    ],
    todayPercent: todayAt >= 0 && todayAt < total ? percent(todayAt) : null,
    totalItems: tasks.length + milestones.length,
    overdueCount: bars.filter(late).length,
    emptyMessage: __('Planlanan başlangıcı ya da bitişi olan görev yok.'),
  }
}

async function ganttPage(ctx: HttpRequestContext, projectId: string, extra: { failure?: FormFailure; saved?: string } = {}, status = 200): Promise<HttpResponse> {
  const [projects, person, canShift, canLink] = await Promise.all([ctx.queries.ask(ListProjects, {}), personNames(ctx), ctx.can('project.task.update'), ctx.can('project.task-link.create')])
  const project = projects.find((p) => p.id === projectId) ?? projects.find((p) => p.status === 'active') ?? projects.find((p) => !isClosed(p.status))
  const plan = project ? await ctx.queries.ask(GetProjectPlan, { projectId: project.id }) : null
  return respond.view(
    'project::gantt',
    {
      project: project ? { id: project.id, title: `${project.code} · ${project.name}`, href: ctx.url('projects.show', { id: project.id }) } : null,
      projects: projects.filter((p) => !isClosed(p.status) || p.id === project?.id).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })),
      chart: plan && chart(ctx, plan, person),
      conflicts: plan?.tasks.filter((t) => t.conflicts.length).length ?? 0,
      unplanned: plan?.tasks.filter((t) => !t.start && !t.end && !t.done).map((t) => ({ label: `${t.number} ${t.name}`, href: ctx.url('tasks.show', { id: t.id }) })) ?? [],
      canShift: canShift && !!project && !isClosed(project.status),
      canLink,
      saved: extra.saved ?? '',
      failure: extra.failure ?? null,
      links: { self: ctx.url('gantt.index'), shift: project ? ctx.url('gantt.shift', { id: project.id }) : '', link: ctx.url('task-links.new'), board: ctx.url('tasks.board') },
    },
    status
  )
}

export const gantt = (ctx: HttpRequestContext) => {
  const moved = Number(str(ctx.query.moved) || NaN)
  return ganttPage(ctx, str(ctx.query.projectId), Number.isInteger(moved) ? { saved: moved ? __('{moved} görev ileri alındı.', { moved }) : __('Kaydırılacak görev yok.') } : {})
}

export async function shift(ctx: HttpRequestContext): Promise<HttpResponse> {
  const projectId = ctx.params.id!
  try {
    const { moved } = await ctx.commands.dispatch(ShiftProjectPlan, { projectId })
    return respond.redirect(`${ctx.url('gantt.index')}?projectId=${projectId}&moved=${moved}`)
  } catch (error) {
    return ganttPage(ctx, projectId, { failure: formFailure(error) }, 422)
  }
}

export async function capacity(ctx: HttpRequestContext): Promise<HttpResponse> {
  const asked = str(ctx.query.date)
  const [data, person] = await Promise.all([ctx.queries.ask(GetCapacity, isDate(asked) ? { date: asked } : {}), personNames(ctx)])
  const href = (date: string) => `${ctx.url('capacity.index')}?date=${date}`
  const tone = (percent: number) => (percent > 100 ? 'danger' : percent >= 80 ? 'warning' : 'success')
  const first = data.weeks[0]!
  return respond.view('project::capacity', {
    weeks: data.weeks.map((w) => `${dmy(w).slice(0, 5)} - ${dmy(addDays(w, 4)).slice(0, 5)}`),
    rows: data.rows
      .map((r) => ({
        name: person(r.userId) || __('Adı görüntülenemeyen kişi'),
        openTasks: r.openTasks,
        cells: r.weeks.map((w) => ({
          hours: __('{load} / {capacity} saat', { load: hourText(w.load, 1), capacity: hourText(w.capacity, 1) }),
          badge: w.percent === null ? { text: Number(w.load) > 0 ? __('Kapasite yok') : __('Çalışmıyor'), variant: Number(w.load) > 0 ? 'danger' : 'default' } : { text: `%${w.percent}`, variant: tone(w.percent) },
          leave: w.leaveDays ? __('{leaveDays} gün izinli', { leaveDays: w.leaveDays }) : '',
        })),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    notes: [
      ...(data.unassigned ? [__('{unassigned} açık görevin sorumlusu yok.', { unassigned: data.unassigned })] : []),
      ...(data.unestimated ? [__('{unestimated} açık görevin tahmini süresi girilmemiş; doluluğa katılmıyor.', { unestimated: data.unestimated })] : []),
    ],
    links: { previous: href(addDays(first, -28)), current: ctx.url('capacity.index'), next: href(addDays(first, 28)), tasks: ctx.url('tasks.index') },
  })
}

export async function profitability(ctx: HttpRequestContext): Promise<HttpResponse> {
  const all = ctx.query.all === '1'
  const data = await ctx.queries.ask(ListProfitability, {})
  const rows = data.filter((r) => all || !isClosed(r.status))
  return respond.view('project::profitability', {
    all,
    unrated: rows.some((r) => Number(r.unratedHours) > 0),
    unknown: rows.some((r) => r.revenue === null),
    rows: rows.map((r) => ({
      href: ctx.url('projects.show', { id: r.projectId }),
      name: `${r.code} · ${r.name}`,
      status: ProjectMachine.states.find((s) => s.id === r.status)?.label ?? r.status,
      unrated: Number(r.unratedHours) > 0,
      cells: [r.contractAmount, r.revenue, r.timeCost, r.expenseCost, r.profit].map((v) => moneyText(v, r.currencyCode)),
      loss: r.profit !== null && r.profit.startsWith('-'),
      margin: r.marginPercent === null ? null : { text: `%${decimalText(r.marginPercent)}`, variant: r.marginPercent.startsWith('-') ? 'danger' : 'success' },
      rest: [r.remainingBudget, r.unbilledAmount].map((v) => moneyText(v, r.currencyCode)),
    })),
    links: { toggle: ctx.url('profitability.index') + (all ? '' : '?all=1') },
  })
}
