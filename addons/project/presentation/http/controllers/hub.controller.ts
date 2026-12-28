/**
 * Proje sayfası: işin bütün konuları projenin kendi sekmelerindedir. Genel bakış sıradaki işi söyler; görev, plan, ekip,
 * zaman ve faturalama sekmeleri o işin yapıldığı yerdir; kapanış sayfası nelerin açık kaldığını gösterir.
 */
import { AuthorizationError, Quantity, __ } from '@atlas/kernel'
import { localDate, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelProject,
  CloseProject,
  CopyProjectPlan,
  ExpenseMachine,
  GetProject,
  GetProjectPlan,
  HoldProject,
  ListBillableTime,
  ListExpenses,
  ListMembers,
  ListMilestones,
  ListPendingTimesheets,
  ListProgressBills,
  ListProjects,
  ListTasks,
  ListTimesheets,
  MilestoneMachine,
  ProgressBillMachine,
  ProjectPanel,
  ShiftProjectPlan,
  StartProject,
  TaskPriorityOptions,
  TimesheetMachine,
  type ProjectDto,
  type ProjectSetupStep,
  type TaskDto,
  type TimesheetDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { tabUrl } from '../place.ts'
import { isOpen, linkName, projectHead, statusLabel, type HubTab, type ProjectHead } from '../project-head.ts'
import { todosOf } from '../signals.ts'
import { dmy, hourText, moneyText, peopleNames } from '../time-view.ts'
import { planChart } from './planning.controller.ts'
import { taskColumns } from './task-board.controller.ts'
import { assigneeOptions, statusesFor } from './task.controller.ts'
import { decided } from './timesheet-approvals.controller.ts'

interface Extra {
  readonly failure?: FormFailure
  readonly saved?: string | null
}
const UPCOMING = 6
const RECENT = 25

const load = (ctx: HttpRequestContext) => ctx.queries.ask(GetProject, { id: ctx.params.id! })
const saved = (ctx: HttpRequestContext): Extra => (ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
const ofProject = <T extends { readonly projectId: string }>(rows: readonly T[], id: string) => rows.filter((r) => r.projectId === id)
/** Okuma izni olmayan kullanıcıda bölüm boş kalır; sayfa yine açılır. */
const rowsIf = async <T>(allowed: boolean, read: () => Promise<T[]>): Promise<T[]> => (allowed ? read() : [])
const byDue = (a: TaskDto, b: TaskDto) => (a.plannedEnd ?? '9').localeCompare(b.plannedEnd ?? '9') || a.number.localeCompare(b.number)
const sumHours = (rows: ReadonlyArray<{ readonly hours: string }>) => rows.reduce((sum, r) => sum.add(Quantity.parse(r.hours, 'HUR', 4)), Quantity.parse('0', 'HUR', 4)).toDecimalString()

function page(ctx: HttpRequestContext, view: string, shared: ProjectHead, data: Record<string, unknown>, extra: Extra, status?: number) {
  return respond.view(`project::projects/${view}`, { head: shared.head, saved: extra.saved ?? '', failure: extra.failure ?? null, ...data }, status ?? (extra.failure ? 422 : 200))
}

/* Genel bakış */

function setupSteps(ctx: HttpRequestContext, project: ProjectDto, { health, can }: ProjectHead) {
  const details = ctx.url('projects.details', { id: project.id })
  const priced = project.billingType === 'time_material'
  const missingPlan = project.billingType === 'fixed' && !!project.contractAmount
  const texts: Record<ProjectSetupStep, { title: string; detail: string; action: string; href: string; allowed: boolean }> = {
    billing: {
      title: priced ? __('Saat ücretini belirleyin') : missingPlan ? __('Kilometre taşlarını ekleyin') : __('Sözleşme bedelini girin'),
      detail: priced ? __('Onaylanan zaman bu ücretle faturalanır; kişiye özel ücret Ekip sekmesindedir.') : missingPlan ? __('Bedel, ulaşılan kilometre taşlarıyla faturalanır.') : __('Kilometre taşı ve hakediş faturaları bu bedelden hesaplanır.'),
      action: missingPlan ? __('Kilometre taşı ekle') : __('Bilgileri gir'),
      href: missingPlan ? tabUrl(ctx, project.id, 'billing') : details,
      allowed: missingPlan ? can.billing : can.update,
    },
    team: { title: __('Ekibi kurun'), detail: __('Zamanı yalnızca ekipteki kişiler yazar, görevler onlara atanır.'), action: __('Ekibi kur'), href: tabUrl(ctx, project.id, 'team'), allowed: can.team },
    tasks: { title: __('İşi görevlere bölün'), detail: __('Görevleri tek tek ekleyin ya da benzer bir projenin planını kopyalayın.'), action: __('Görevleri ekle'), href: tabUrl(ctx, project.id, 'tasks'), allowed: can.tasks },
    budget: { title: __('Bütçe koyun'), detail: __('Süre ya da tutar bütçesi girilirse aşılmadan önce uyarılırsınız.'), action: __('Bütçe gir'), href: details, allowed: can.update },
  }
  return health.setup
    .filter((s) => s.id !== 'billing' || project.billingType !== 'internal')
    .map((s) => ({ done: s.done, title: texts[s.id].title, detail: texts[s.id].detail, action: !s.done && texts[s.id].allowed ? { text: texts[s.id].action, href: texts[s.id].href } : null }))
}

async function overviewPage(ctx: HttpRequestContext, project: ProjectDto, extra: Extra): Promise<HttpResponse> {
  const shared = await projectHead(ctx, project, 'overview')
  const { health, can } = shared
  const [tasks, statuses, person, canStart, panels] = await Promise.all([
    rowsIf(can.tasks, async () => ofProject(await ctx.queries.ask(ListTasks, {}), project.id)),
    rowsIf(can.tasks, () => statusesFor(ctx, project.id)),
    peopleNames(ctx),
    ctx.can('project.project.start'),
    ctx.panels(ProjectPanel, { projectId: project.id, status: project.status }),
  ])
  const done = new Set(statuses.filter((s) => s.isDone).map((s) => s.id))
  const status = new Map(statuses.map((s) => [s.id, s.name]))
  const today = localDate(new Date())
  const next = health.nextMilestone
  const { contract } = health
  const money = (v: string) => moneyText(v, project.currencyCode)
  return page(
    ctx,
    'overview',
    shared,
    {
      draft: project.status === 'draft',
      closed: !isOpen(project) ? statusLabel(project.status) : '',
      canStart,
      setup: setupSteps(ctx, project, shared),
      todos: todosOf(ctx, project, health, can),
      upcoming: tasks
        .filter((t) => !done.has(t.statusId ?? ''))
        .sort(byDue)
        .slice(0, UPCOMING)
        .map((t) => ({ href: ctx.url('tasks.show', { id: t.id }), name: `${t.number} ${t.name}`, person: person(t.assigneeId), status: status.get(t.statusId ?? '') ?? '', due: dmy(t.plannedEnd), late: !!t.plannedEnd && t.plannedEnd < today })),
      milestone: next && can.billing ? { name: next.name, due: dmy(next.dueDate), late: !!next.dueDate && next.dueDate < today, href: ctx.url('milestones.show', { id: next.id }) } : null,
      contract: contract && [
        { label: __('Sözleşme bedeli'), value: money(contract.amount) },
        { label: __('Faturalanan'), value: money(contract.invoiced) },
        { label: __('Faturaya hazır'), value: money(contract.ready) },
        { label: __('Kalan'), value: money(contract.remaining) },
      ],
      description: project.description,
      order: project.salesOrderRef,
      panels,
      links: { tasks: can.tasks ? tabUrl(ctx, project.id, 'tasks') : '', billing: can.billing ? tabUrl(ctx, project.id, 'billing') : '' },
    },
    extra
  )
}

export const overview = async (ctx: HttpRequestContext) => overviewPage(ctx, await load(ctx), saved(ctx))

const TRANSITIONS = { start: StartProject, hold: HoldProject, close: CloseProject, cancel: CancelProject } as const

/** Süreç düğmesi. Kapanış reddedilirse kapanış sayfasında, öbürleri genel bakışta gösterilir. */
export function act(transition: keyof typeof TRANSITIONS) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const project = await load(ctx)
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], { id: project.id, version: Number(ctx.body.version) || project.version })
      return respond.redirect(`${ctx.url('projects.show', { id: project.id })}?saved=1`)
    } catch (error) {
      const failure = formFailure(error)
      return transition === 'close' ? closingPage(ctx, project, { failure }) : overviewPage(ctx, project, { failure })
    }
  }
}

/* Görevler */

/** Alt görev üst görevinin altında; aynı düzeyde termine göre */
function tree(tasks: readonly TaskDto[]): Array<{ task: TaskDto; depth: number }> {
  const ids = new Set(tasks.map((t) => t.id))
  const children = Map.groupBy(tasks, (t) => (t.parentId && ids.has(t.parentId) ? t.parentId : null))
  const walk = (id: string | null, depth: number): Array<{ task: TaskDto; depth: number }> => [...(children.get(id) ?? [])].sort(byDue).flatMap((task) => [{ task, depth }, ...walk(task.id, depth + 1)])
  return walk(null, 0)
}

async function tasksPage(ctx: HttpRequestContext, project: ProjectDto, extra: Extra): Promise<HttpResponse> {
  const board = ctx.query.view === 'board'
  const shared = await projectHead(ctx, project, 'tasks')
  const [all, statuses, person, people, canCreate, canUpdate, projects, columns] = await Promise.all([
    ctx.queries.ask(ListTasks, {}),
    statusesFor(ctx, project.id),
    peopleNames(ctx),
    assigneeOptions(ctx, project.id),
    ctx.can('project.task.create'),
    ctx.can('project.task.update'),
    ctx.queries.ask(ListProjects, {}),
    board ? taskColumns(ctx, project.id) : null,
  ])
  const tasks = ofProject(all, project.id)
  const times = await rowsIf(shared.can.time, async () => ofProject(await ctx.queries.ask(ListTimesheets, {}), project.id))
  const spent = Map.groupBy(times.filter((r) => r.taskId), (r) => r.taskId)
  const status = new Map(statuses.map((s) => [s.id, s]))
  const finish = statuses.find((s) => s.isDone)
  const today = localDate(new Date())
  const open = isOpen(project)
  const planned = new Set(all.map((t) => t.projectId))
  const own = ctx.url('projects.tasks', { id: project.id })
  return page(
    ctx,
    'tasks',
    shared,
    {
      projectId: project.id,
      board: columns,
      rows: tree(tasks).map(({ task: t, depth }) => {
        const state = status.get(t.statusId ?? '')
        const done = !!state?.isDone
        return {
          id: t.id,
          href: ctx.url('tasks.show', { id: t.id }),
          name: `${t.number} ${t.name}`,
          depth,
          done,
          person: person(t.assigneeId),
          status: state?.name ?? '',
          urgent: t.priority === 'high' || t.priority === 'urgent' ? TaskPriorityOptions.find((o) => o.value === t.priority)!.label : '',
          due: dmy(t.plannedEnd),
          late: !done && !!t.plannedEnd && t.plannedEnd < today,
          hours: [hourText(sumHours(spent.get(t.id) ?? []), 2), hourText(t.estimateHours, 2)],
          finish: canUpdate && open && !done && finish ? ctx.url('tasks.set-status', { id: t.id }) : '',
        }
      }),
      finishId: finish?.id ?? '',
      seesTime: shared.can.time,
      canCreate: canCreate && open,
      billable: project.billingType === 'time_material',
      people,
      // Yalnızca boş projede: dolu projeye kopyalanan plan işleri çoğaltır.
      sources: canCreate && open && !tasks.length ? projects.filter((p) => p.id !== project.id && planned.has(p.id)).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })) : [],
      links: { list: own, board: `${own}?view=board`, create: `${ctx.url('tasks.new')}?projectId=${project.id}`, store: ctx.url('tasks.store'), copy: ctx.url('projects.copy-plan', { id: project.id }) },
    },
    extra
  )
}

export async function tasks(ctx: HttpRequestContext): Promise<HttpResponse> {
  const copied = Number(str(ctx.query.copied) || NaN)
  return tasksPage(ctx, await load(ctx), Number.isInteger(copied) ? { saved: __('{copied} görev kopyalandı. Tarihleri ve sorumluları gözden geçirin.', { copied }) } : saved(ctx))
}

export async function copyPlan(ctx: HttpRequestContext): Promise<HttpResponse> {
  const project = await load(ctx)
  try {
    const { tasks: copied } = await ctx.commands.dispatch(CopyProjectPlan, { fromProjectId: str(ctx.body.fromProjectId), toProjectId: project.id, team: ctx.body.team === '1' })
    return respond.redirect(`${tabUrl(ctx, project.id, 'tasks')}?copied=${copied}`)
  } catch (error) {
    return tasksPage(ctx, project, { failure: formFailure(error) })
  }
}

/* Plan */

async function planPage(ctx: HttpRequestContext, project: ProjectDto, extra: Extra): Promise<HttpResponse> {
  const shared = await projectHead(ctx, project, 'plan')
  const [plan, person, canShift, canLink, canUnlink] = await Promise.all([
    ctx.queries.ask(GetProjectPlan, { projectId: project.id }),
    peopleNames(ctx),
    ctx.can('project.task.update'),
    ctx.can('project.task-link.create'),
    ctx.can('project.task-link.delete'),
  ])
  const name = new Map(plan.tasks.map((t) => [t.id, `${t.number} ${t.name}`]))
  const open = isOpen(project)
  return page(
    ctx,
    'plan',
    shared,
    {
      projectId: project.id,
      chart: planChart(ctx, plan, person),
      conflicts: plan.tasks.filter((t) => t.conflicts.length).length,
      unplanned: plan.tasks.filter((t) => !t.start && !t.end && !t.done).map((t) => ({ label: name.get(t.id)!, href: ctx.url('tasks.show', { id: t.id }) })),
      dependencies: plan.links.map((l) => ({
        href: ctx.url('task-links.show', { id: l.id }),
        from: name.get(l.fromTaskId) ?? '',
        to: name.get(l.toTaskId) ?? '',
        lag: l.lagDays ? __('{days} gün sonra', { days: l.lagDays }) : __('Hemen ardından'),
        remove: canUnlink && open ? ctx.url('task-links.delete', { id: l.id }) : '',
      })),
      choices: plan.tasks.map((t) => ({ value: t.id, label: name.get(t.id)! })),
      canShift: canShift && open,
      canLink: canLink && open && plan.tasks.length > 1,
      links: { shift: ctx.url('gantt.shift', { id: project.id }), link: ctx.url('task-links.store'), tasks: tabUrl(ctx, project.id, 'tasks') },
    },
    extra
  )
}

export async function plan(ctx: HttpRequestContext): Promise<HttpResponse> {
  const moved = Number(str(ctx.query.moved) || NaN)
  return planPage(ctx, await load(ctx), Number.isInteger(moved) ? { saved: moved ? __('{moved} görev ileri alındı.', { moved }) : __('Kaydırılacak görev yok.') } : saved(ctx))
}

/** Öncülü bitmeden başlayan görevleri ileri taşır. */
export async function shift(ctx: HttpRequestContext): Promise<HttpResponse> {
  const project = await load(ctx)
  try {
    const { moved } = await ctx.commands.dispatch(ShiftProjectPlan, { projectId: project.id })
    return respond.redirect(`${tabUrl(ctx, project.id, 'plan')}?moved=${moved}`)
  } catch (error) {
    return planPage(ctx, project, { failure: formFailure(error) })
  }
}

/* Ekip */

export async function team(ctx: HttpRequestContext): Promise<HttpResponse> {
  const project = await load(ctx)
  const shared = await projectHead(ctx, project, 'team')
  const { can } = shared
  const [members, all, statuses, times, person, everyone, canCreate, seesCost, manager] = await Promise.all([
    ctx.queries.ask(ListMembers, {}),
    rowsIf(can.tasks, () => ctx.queries.ask(ListTasks, {})),
    rowsIf(can.tasks, () => statusesFor(ctx, project.id)),
    rowsIf(can.time, () => ctx.queries.ask(ListTimesheets, {})),
    peopleNames(ctx),
    assigneeOptions(ctx, undefined),
    ctx.can('project.member.create'),
    ctx.can('project.cost.read'),
    linkName(ctx, 'baseUser', project.managerUserId),
  ])
  const done = new Set(statuses.filter((s) => s.isDone).map((s) => s.id))
  const list = ofProject(members, project.id)
  const inTeam = new Set(list.map((m) => m.userId))
  const rows = ofProject(times, project.id)
  const open = ofProject(all, project.id).filter((t) => !done.has(t.statusId ?? ''))
  const priced = project.billingType === 'time_material'
  const rate = (v: string | null) => moneyText(v, project.currencyCode)
  return page(
    ctx,
    'team',
    shared,
    {
      projectId: project.id,
      manager,
      priced,
      seesCost,
      rows: list
        .map((m) => ({
          href: ctx.url('members.show', { id: m.id }),
          name: person(m.userId),
          role: m.role,
          bill: m.billRate ? rate(m.billRate) : project.hourlyRate ? __('{rate} (proje ücreti)', { rate: rate(project.hourlyRate) }) : '',
          cost: rate(m.costRate),
          tasks: open.filter((t) => t.assigneeId === m.userId).length,
          hours: hourText(sumHours(rows.filter((r) => r.userId === m.userId)), 2),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
      canCreate: canCreate && isOpen(project),
      people: everyone.filter((o) => !inTeam.has(o.value)),
      currency: project.currencyCode,
      links: { store: ctx.url('members.store'), capacity: (await ctx.can('project.capacity.read')) ? ctx.url('capacity.index') : '' },
    },
    saved(ctx)
  )
}

/* Zaman */

export async function time(ctx: HttpRequestContext): Promise<HttpResponse> {
  const project = await load(ctx)
  const shared = await projectHead(ctx, project, 'time')
  const { can } = shared
  const [all, pending, person, tasks, canReject, canCreate] = await Promise.all([
    ctx.queries.ask(ListTimesheets, {}),
    rowsIf(can.approve, () => ctx.queries.ask(ListPendingTimesheets, {})),
    peopleNames(ctx),
    rowsIf(can.tasks, () => ctx.queries.ask(ListTasks, {})),
    ctx.can('project.timesheet.reject'),
    ctx.can('project.timesheet.create'),
  ])
  const rows = ofProject(all, project.id).sort((a, b) => b.workDate.localeCompare(a.workDate))
  const task = new Map(tasks.map((t) => [t.id, `${t.number} ${t.name}`]))
  const cells = (r: TimesheetDto) => [dmy(r.workDate), person(r.userId), task.get(r.taskId ?? '') ?? '', r.description, hourText(r.hours, 2)]
  const total = (list: readonly TimesheetDto[], ...states: string[]) => hourText(sumHours(list.filter((r) => states.includes(r.status))), 2)
  return page(
    ctx,
    'time',
    shared,
    {
      projectId: project.id,
      pending: ofProject(pending, project.id).map((r) => ({ id: r.id, href: ctx.url('timesheets.show', { id: r.id }), cells: cells(r) })),
      canReject,
      people: [...Map.groupBy(rows, (r) => r.userId)]
        .map(([id, list]) => ({ name: person(id), cells: [total(list, 'draft'), total(list, 'submitted'), total(list, 'approved', 'invoiced')] }))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
      rows: rows.slice(0, RECENT).map((r) => ({ href: ctx.url('timesheets.show', { id: r.id }), cells: cells(r), status: { text: TimesheetMachine.states.find((s) => s.id === r.status)?.label ?? r.status, variant: stateTone(TimesheetMachine, r.status) } })),
      count: rows.length,
      canCreate: canCreate && isOpen(project),
      links: {
        create: `${ctx.url('timesheets.new')}?projectId=${project.id}`,
        week: ctx.url('timesheets.week'),
        all: `${ctx.url('timesheets.index')}?qf=projectId&q=${encodeURIComponent(project.code)}`,
        approve: ctx.url('timesheets.approve-selected'),
        reject: ctx.url('timesheets.reject-selected'),
      },
    },
    { saved: decided(ctx) ?? saved(ctx).saved ?? '' }
  )
}

/* Faturalama */

interface Machine {
  readonly states: ReadonlyArray<{ readonly id: string; readonly label: string }>
  readonly transitions: ReadonlyArray<{ readonly id: string; readonly label: string; readonly from: readonly string[] }>
}

/** Satırın ileri giden adımı (Ulaşıldı, Onayla, Faturala); geri alma kaydın kendi sayfasındadır. */
async function stepper(ctx: HttpRequestContext, machine: Machine, entity: string, route: string, ids: readonly string[]) {
  const allowed = new Set((await Promise.all(ids.map(async (id) => ((await ctx.can(`project.${entity}.${id}`)) ? id : '')))).filter(Boolean))
  return (row: { readonly id: string; readonly status: string; readonly version: number }, skip = false) => {
    const step = machine.transitions.find((t) => ids.includes(t.id) && t.from.includes(row.status))
    return step && allowed.has(step.id) && !skip ? { text: step.label, url: ctx.url(`${route}.${step.id}`, { id: row.id }), version: row.version } : null
  }
}
const stateOf = (machine: Machine & Parameters<typeof stateTone>[0], status: string) => ({ text: machine.states.find((s) => s.id === status)?.label ?? status, variant: stateTone(machine, status) })

export async function billing(ctx: HttpRequestContext): Promise<HttpResponse> {
  const project = await load(ctx)
  const shared = await projectHead(ctx, project, 'billing')
  if (!shared.can.billing) throw new AuthorizationError(__('Bu projenin faturalama bilgilerini görme izniniz yok.'))
  const { health, can } = shared
  const kind = project.billingType
  const [seesMilestones, seesBills, seesExpenses, seesInvoice, addMilestone, addBill, addExpense] = await Promise.all(
    ['project.milestone.read', 'project.progress-bill.read', 'project.expense.read', 'finance.invoice.read', 'project.milestone.create', 'project.progress-bill.create', 'project.expense.create'].map((p) => ctx.can(p))
  )
  const [milestones, bills, expenses, times, nextMilestone, nextBill, nextExpense] = await Promise.all([
    rowsIf(!!seesMilestones, async () => ofProject(await ctx.queries.ask(ListMilestones, {}), project.id)),
    rowsIf(!!seesBills && kind === 'progress', async () => ofProject(await ctx.queries.ask(ListProgressBills, {}), project.id)),
    rowsIf(!!seesExpenses, async () => ofProject(await ctx.queries.ask(ListExpenses, {}), project.id)),
    rowsIf(can.invoice && kind === 'time_material', () => ctx.queries.ask(ListBillableTime, { projectId: project.id })),
    stepper(ctx, MilestoneMachine, 'milestone', 'milestones', ['reach', 'invoice']),
    stepper(ctx, ProgressBillMachine, 'progress-bill', 'progress-bills', ['approve', 'invoice']),
    stepper(ctx, ExpenseMachine, 'expense', 'expenses', ['approve', 'invoice']),
  ])
  const money = (v: string | null) => moneyText(v, project.currencyCode)
  const invoice = (id: string) => (id && seesInvoice ? `/finance/invoices/${id}` : '')
  const today = localDate(new Date())
  const open = isOpen(project)
  const { contract, budget } = health
  const unrated = times.filter((r) => r.rate === null).length
  return page(
    ctx,
    'billing',
    shared,
    {
      projectId: project.id,
      kind,
      order: project.salesOrderRef,
      noContract: (kind === 'fixed' || kind === 'progress') && !project.contractAmount && !project.salesOrderRef,
      contract: contract && {
        percent: Math.min(100, Math.floor((Number(contract.invoiced) * 100) / (Number(contract.amount) || 1))),
        items: [
          { label: __('Sözleşme bedeli'), value: money(contract.amount) },
          { label: __('Faturalanan'), value: money(contract.invoiced) },
          { label: __('Faturaya hazır'), value: money(contract.ready) },
          { label: __('Kalan'), value: money(contract.remaining) },
        ],
        unplanned: Number(contract.unplanned) ? money(contract.unplanned) : '',
      },
      waiting:
        kind === 'time_material'
          ? {
              items: [
                { label: __('Faturalanabilir süre'), value: __('{hours} saat', { hours: hourText(budget.unbilledHours, 2) }) },
                { label: __('Faturalanabilir tutar'), value: money(budget.unbilledAmount) },
                { label: __('Faturalanan'), value: money(budget.invoicedAmount) },
              ],
              ready: !!Number(budget.unbilledAmount),
              unrated,
              href: can.invoice ? `${ctx.url('billing.index')}?projectId=${project.id}` : '',
            }
          : null,
      showMilestones: !!seesMilestones && (kind === 'fixed' || milestones.length > 0),
      milestones: [...milestones]
        .sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'))
        .map((m) => ({
          href: ctx.url('milestones.show', { id: m.id }),
          name: m.name,
          due: dmy(m.dueDate),
          late: m.status === 'planned' && !!m.dueDate && m.dueDate < today,
          amount: money(m.amount),
          status: stateOf(MilestoneMachine, m.status),
          step: nextMilestone(m, m.status === 'reached' && m.amount === null),
          invoice: invoice(m.invoiceId),
        })),
      showBills: !!seesBills && kind === 'progress',
      bills: [...bills]
        .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd))
        .map((b) => ({ href: ctx.url('progress-bills.show', { id: b.id }), number: b.number, period: dmy(b.periodEnd), percent: `%${hourText(b.progressPercent, 2)}`, amount: money(b.thisAmount), status: stateOf(ProgressBillMachine, b.status), step: nextBill(b), invoice: invoice(b.invoiceId) })),
      showExpenses: !!seesExpenses,
      expenses: [...expenses]
        .sort((a, b) => b.spentOn.localeCompare(a.spentOn))
        .map((x) => ({
          href: ctx.url('expenses.show', { id: x.id }),
          date: dmy(x.spentOn),
          name: x.description,
          document: x.documentNo,
          amount: money(x.amount),
          billable: x.billable ? __('Müşteriye yansıtılır') : __('Şirket karşılar'),
          status: stateOf(ExpenseMachine, x.status),
          step: nextExpense(x, x.status === 'approved' && !x.billable),
          invoice: invoice(x.invoiceId),
        })),
      canAddMilestone: !!addMilestone && open,
      currency: project.currencyCode,
      links: {
        details: ctx.url('projects.details', { id: project.id }),
        milestone: ctx.url('milestones.store'),
        bill: addBill && open && kind === 'progress' ? `${ctx.url('progress-bills.new')}?projectId=${project.id}` : '',
        expense: addExpense && open ? `${ctx.url('expenses.new')}?projectId=${project.id}` : '',
      },
    },
    saved(ctx)
  )
}

/* Kapanış */

async function closingPage(ctx: HttpRequestContext, project: ProjectDto, extra: Extra): Promise<HttpResponse> {
  const shared = await projectHead(ctx, project, 'closing')
  const { health, can } = shared
  const [bills, expenses, milestones] = await Promise.all([
    rowsIf(await ctx.can('project.progress-bill.read'), async () => ofProject(await ctx.queries.ask(ListProgressBills, {}), project.id)),
    rowsIf(await ctx.can('project.expense.read'), async () => ofProject(await ctx.queries.ask(ListExpenses, {}), project.id)),
    rowsIf(await ctx.can('project.milestone.read'), async () => ofProject(await ctx.queries.ask(ListMilestones, {}), project.id)),
  ])
  const to = (allowed: boolean, tab: Exclude<HubTab, 'overview' | 'details' | 'closing'>, text: string) => (allowed ? { text, href: tabUrl(ctx, project.id, tab) } : null)
  const openTasks = health.tasks.total - health.tasks.done
  const drafts = bills.filter((b) => b.status === 'draft' || b.status === 'pending_approval').length + expenses.filter((x) => x.status === 'draft').length
  const planned = milestones.filter((m) => m.status === 'planned').length
  const time = health.waitingTime + health.draftTime
  const ready = !!Number(health.budget.unbilledAmount)
  const amount = moneyText(health.budget.unbilledAmount, project.currencyCode)
  const checks = [
    { ok: !openTasks, title: openTasks ? __('{open} görev açık', { open: openTasks }) : __('Bütün görevler bitti'), detail: __('Kapanan projede görev değiştirilemez.'), action: to(can.tasks, 'tasks', __('Görevlere bak')) },
    { ok: !time, title: time ? __('{time} zaman kaydı onaylanmadı', { time }) : __('Bütün zaman kayıtları onaylı'), detail: __('Onaylanmadan ya da silinmeden proje kapatılamaz.'), action: to(can.time, 'time', can.approve ? __('Zamanı onayla') : __('Zamana bak')) },
    ...(project.billingType === 'internal'
      ? []
      : [{ ok: !ready, title: ready ? __('{amount} henüz faturalanmadı', { amount }) : __('Bekleyen fatura yok'), detail: __('Faturayı kapanıştan sonra da kesebilirsiniz; unutulmaması için önce kesmeniz önerilir.'), action: to(can.billing, 'billing', __('Faturalamaya geç')) }]),
    ...(milestones.length ? [{ ok: !planned, title: planned ? __('{planned} kilometre taşına ulaşılmadı', { planned }) : __('Bütün kilometre taşlarına ulaşıldı'), detail: __('Ulaşılmayan kilometre taşı faturalanamaz.'), action: to(can.billing, 'billing', __('Kilometre taşlarını aç')) }] : []),
    ...(bills.length + expenses.length ? [{ ok: !drafts, title: drafts ? __('{drafts} hakediş ya da masraf taslakta', { drafts }) : __('Hakediş ve masraflar onaylı'), detail: __('Taslak kayıt maliyete ve faturaya girmez.'), action: to(can.billing, 'billing', __('Kayıtlara bak')) }] : []),
  ]
  return page(
    ctx,
    'closing',
    shared,
    {
      checks: checks.map((c) => (c.ok ? { ...c, detail: '', action: null } : c)),
      left: checks.filter((c) => !c.ok).length,
      canClose: can.close && (project.status === 'active' || project.status === 'on_hold'),
      blocked: time > 0,
      version: project.version,
      links: { close: ctx.url('projects.close', { id: project.id }), show: ctx.url('projects.show', { id: project.id }) },
    },
    extra
  )
}

export const closing = async (ctx: HttpRequestContext) => closingPage(ctx, await load(ctx), {})
