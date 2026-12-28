/** Projenin sağlığı: görev, zaman, bütçe ve sözleşme kayıtlarından ilerleme ve dikkat isteyen konular. */
import { Money } from '@atlas/kernel'
import { ID, InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListProjectHealth, type ProjectHealthDto } from '../contracts/index.ts'
import { sumMoney } from '../domain/billing.ts'
import { elapsedOf, levelOf, progressOf, setupOf, signalsOf } from '../domain/health.ts'
import { hours } from '../domain/time.ts'
import { visibleProject } from './access.ts'
import { billRateOf, budgetOf, isBillable, itemsOf, loadItems, type ProjectItems } from './budget.ts'
import type { MemberRow, ProjectAppTables, ProjectRow, TaskRow, TimesheetRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { MAX_IDS } from './timesheet-week.ts'

/** Sözleşme bedelinin ne kadarı faturalandı, ne kadarı hazır. Bedel siparişten faturalanıyorsa burada izlenmez. */
function contractOf(project: ProjectRow, items: ProjectItems): ProjectHealthDto['contract'] {
  if (!project.contract_amount || project.sales_order_ref || (project.billing_type !== 'fixed' && project.billing_type !== 'progress')) return null
  const currency = project.currency_code
  const total = (values: ReadonlyArray<string | null>) => sumMoney(values.flatMap((v) => (v === null ? [] : [Money.parse(v, currency)])), currency)
  const fixed = project.billing_type === 'fixed'
  const of = (milestone: string, bill: string) =>
    fixed ? total(items.milestones.filter((m) => m.status === milestone).map((m) => m.amount)) : total(items.bills.filter((b) => b.status === bill).map((b) => b.this_amount))
  const amount = Money.parse(project.contract_amount, currency)
  const invoiced = of('invoiced', 'invoiced')
  const unplanned = fixed ? amount.subtract(total(items.milestones.map((m) => m.amount))) : Money.zero(currency)
  return {
    amount: amount.toDecimalString(),
    invoiced: invoiced.toDecimalString(),
    ready: of('reached', 'approved').toDecimalString(),
    remaining: amount.subtract(invoiced).toDecimalString(),
    unplanned: (unplanned.isNegative() ? Money.zero(currency) : unplanned).toDecimalString(),
  }
}

/** Sözleşme türünün fatura kesmek için istediği bilgi girilmiş mi */
function billingReady(project: ProjectRow, members: readonly MemberRow[], items: ProjectItems): boolean {
  if (project.billing_type === 'internal' || project.sales_order_ref) return true
  if (project.billing_type === 'time_material') return !!project.hourly_rate || (members.length > 0 && members.every((m) => m.bill_rate !== null))
  return !!project.contract_amount && (project.billing_type === 'progress' || items.milestones.length > 0)
}

export interface HealthRows {
  readonly tasks: readonly TaskRow[]
  readonly times: readonly TimesheetRow[]
  readonly members: readonly MemberRow[]
  readonly items: ProjectItems
  readonly done: ReadonlySet<string>
  readonly today: string
  readonly alertPercent: number
  readonly seesCost: boolean
}

export function healthOf(project: ProjectRow, rows: HealthRows): ProjectHealthDto {
  const { today, times, members, items, done } = rows
  const full = budgetOf(project, times, members, rows.alertPercent, items)
  const budget = rows.seesCost ? full : { ...full, cost: null, amountPercent: null, unratedHours: null }
  const isDone = (x: TaskRow) => done.has(x.status_id ?? '')
  const open = rows.tasks.filter((x) => !isDone(x))
  const planned = items.milestones.filter((m) => m.status === 'planned')
  const contract = contractOf(project, items)
  const budgets = [budget.hoursPercent, budget.amountPercent].filter((p) => p !== null)
  const facts = {
    status: project.status,
    billingType: project.billing_type,
    endDate: project.end_date,
    today,
    members: members.length,
    tasks: {
      total: rows.tasks.length,
      done: rows.tasks.length - open.length,
      late: open.filter((x) => x.planned_end && x.planned_end < today).length,
      unassigned: open.filter((x) => !x.assignee_id).length,
      unplanned: open.filter((x) => !x.planned_end).length,
    },
    progressPercent: progressOf(rows.tasks.map((x) => ({ id: x.id, parentId: x.parent_id, done: isDone(x), estimate: x.estimate_hours ? hours(x.estimate_hours).value : 0 }))),
    elapsedPercent: elapsedOf(project.start_date, project.end_date, today),
    budgetPercent: budgets.length ? Math.max(...budgets) : null,
    alertPercent: rows.alertPercent,
    waitingTime: times.filter((r) => r.status === 'submitted').length,
    lateMilestones: planned.filter((m) => m.due_date && m.due_date < today).length,
    readyToInvoice: !Money.parse(budget.unbilledAmount, project.currency_code).isZero(),
    unpricedTime: times.some((r) => isBillable(project, r) && billRateOf(project, members, r.user_id) === null),
    unplannedContract: !!contract && !Money.parse(contract.unplanned, project.currency_code).isZero(),
    billingReady: billingReady(project, members, items),
  }
  const signals = signalsOf(facts)
  // Maliyeti göremeyen kullanıcıda da "bütçe girildi" adımı doğru görünür.
  const hasBudget = project.budget_hours !== null || project.budget_amount !== null
  const next = [...planned].sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))[0]
  return {
    projectId: project.id,
    level: levelOf(signals),
    signals,
    setup: setupOf({ ...facts, budgetPercent: hasBudget ? 0 : null }),
    members: facts.members,
    tasks: facts.tasks,
    progressPercent: facts.progressPercent,
    elapsedPercent: facts.elapsedPercent,
    waitingTime: facts.waitingTime,
    draftTime: times.filter((r) => r.status === 'draft').length,
    lateMilestones: facts.lateMilestones,
    nextMilestone: next ? { id: next.id, name: next.name, dueDate: next.due_date } : null,
    budget,
    contract,
  }
}

export function healthQueryHandlers(t: ProjectAppTables) {
  const list: QueryHandlerRegistration<{ ids?: readonly string[] }, ProjectHealthDto[]> = {
    query: ListProjectHealth,
    access: { permission: 'project.project.read' },
    validate(input) {
      const r = new InputReader(input)
      const given = (input as { ids?: unknown } | null)?.ids !== undefined
      const ids = r.list('ids', { pattern: ID, max: MAX_IDS })
      r.done()
      return given ? { ids } : {}
    },
    async handle({ ids }, ctx) {
      const projects = (await t.projects.select({ anyOf: [ids ? [{ id: { in: [...ids] } }] : [{}]], orderBy: [['code', 'asc']] })).filter(await visibleProject(ctx, t))
      const only = ids?.length === 1 ? ids[0] : undefined
      const where = only ? { project_id: only } : {}
      const by = <T extends { project_id: string }>(rows: readonly T[]) => Map.groupBy(rows, (r) => r.project_id)
      const tasks = by(await t.tasks.find(where))
      const times = by(await t.timesheets.find(where))
      const members = by(await t.members.find(where))
      const items = await loadItems(t, only)
      const done = new Set((await t.taskStatuses.find({ is_done: 1 })).map((s) => s.id))
      const { budgetAlert } = await loadSettings(t.settings)
      const seesCost = await ctx.can('project.cost.read')
      const today = localDate(ctx.now())
      return projects.map((p) =>
        healthOf(p, { tasks: tasks.get(p.id) ?? [], times: times.get(p.id) ?? [], members: members.get(p.id) ?? [], items: itemsOf(items, p.id), done, today, alertPercent: budgetAlert, seesCost })
      )
    },
  }
  return [list]
}
