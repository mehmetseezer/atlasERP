/** Bütçe takibi (Modül Kitapçığı project, kural 6): onaylı zaman ve masrafın maliyeti, faturalanan ve faturalanmayı bekleyen tutar. */
import { Money, sourceText } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListProjectBudgets, type ProjectBudgetDto } from '../contracts/index.ts'
import { amountOf, sumMoney, timeLines, usedPercent, type TimeEntry } from '../domain/billing.ts'
import { hours, hoursText, sumHours } from '../domain/time.ts'
import { visibleProject } from './access.ts'
import { withMarkup } from '../domain/progress.ts'
import type { ExpenseRow, MemberRow, MilestoneRow, ProgressBillRow, ProjectAppTables, ProjectRow, TimesheetRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const SPENT = new Set(['approved', 'invoiced'])

/** Fatura saat ücreti: üyenin ücreti, yoksa projenin saat ücreti. */
export const billRateOf = (project: ProjectRow, members: readonly MemberRow[], userId: string): string | null =>
  members.find((m) => m.project_id === project.id && m.user_id === userId)?.bill_rate ?? project.hourly_rate

/** Fatura bekleyen zaman: zaman ve malzeme projesinin onaylı ve faturalanabilir kaydı. */
export const isBillable = (project: ProjectRow, row: TimesheetRow) => project.billing_type === 'time_material' && row.status === 'approved' && row.billable === 1

const entry = (row: TimesheetRow, rate: string): TimeEntry => ({ id: row.id, userId: row.user_id, taskId: row.task_id, workDate: row.work_date, hours: row.hours, rate })

/** Zaman dışında maliyet ve fatura doğuran kayıtlar */
export interface ProjectItems {
  readonly expenses: readonly ExpenseRow[]
  readonly milestones: readonly MilestoneRow[]
  readonly bills: readonly ProgressBillRow[]
}
const NO_ITEMS: ProjectItems = { expenses: [], milestones: [], bills: [] }

export async function loadItems(t: ProjectAppTables, projectId?: string): Promise<ProjectItems> {
  const where = projectId ? { project_id: projectId } : {}
  return { expenses: await t.expenses.find(where), milestones: await t.milestones.find(where), bills: await t.progressBills.find(where) }
}
export const itemsOf = (items: ProjectItems, projectId: string): ProjectItems => ({
  expenses: items.expenses.filter((r) => r.project_id === projectId),
  milestones: items.milestones.filter((r) => r.project_id === projectId),
  bills: items.bills.filter((r) => r.project_id === projectId),
})
/** Onaylı masraf, müşteriye yansıtılsa da maliyettir. */
export const expenseCost = (rows: readonly ExpenseRow[], currency: string): Money => sumMoney(rows.filter((r) => SPENT.has(r.status)).map((r) => Money.parse(r.amount, currency)), currency)

/** Faturalanan (`invoiced`) ya da faturayı bekleyen kilometre taşı, hakediş ve masraf tutarları */
function itemAmounts(project: ProjectRow, items: ProjectItems, invoiced: boolean): Money[] {
  const currency = project.currency_code
  const money = (v: string | null) => (v === null ? [] : [Money.parse(v, currency)])
  // Siparişten açılan projenin bedeli satıştan faturalanır.
  const own = project.sales_order_ref ? { milestones: [], bills: [] } : items
  return [
    ...own.milestones.filter((r) => r.status === (invoiced ? 'invoiced' : 'reached')).flatMap((r) => money(r.amount)),
    ...own.bills.filter((r) => r.status === (invoiced ? 'invoiced' : 'approved')).flatMap((r) => money(r.this_amount)),
    ...items.expenses.filter((r) => r.billable === 1 && r.status === (invoiced ? 'invoiced' : 'approved')).map((r) => withMarkup(r.amount, r.markup, currency)),
  ]
}

export function budgetOf(project: ProjectRow, rows: readonly TimesheetRow[], members: readonly MemberRow[], alertPercent = 0, items: ProjectItems = NO_ITEMS): ProjectBudgetDto {
  const currency = project.currency_code
  const spent = rows.filter((r) => SPENT.has(r.status))
  const used = sumHours(spent.map((r) => r.hours))
  const memberCost = new Map(members.filter((m) => m.project_id === project.id).map((m) => [m.user_id, m.cost_rate]))
  const costs = spent.map((r) => ({ row: r, rate: r.cost_rate ?? memberCost.get(r.user_id) ?? null }))
  const cost = sumMoney(costs.flatMap(({ row, rate }) => (rate === null ? [] : [amountOf(hours(row.hours), rate, currency)])), currency).add(expenseCost(items.expenses, currency))
  // Yuvarlama faturadakiyle aynı olsun diye her faturanın satırları ayrı toplanır.
  const invoices = Map.groupBy(rows.filter((r) => r.status === 'invoiced' && r.bill_rate !== null), (r) => r.invoice_id)
  const invoiced = [...invoices.values()].flatMap((list) => timeLines(list.map((r) => entry(r, r.bill_rate!)), currency).map((l) => l.amount))
  const waiting = rows.filter((r) => isBillable(project, r))
  const priced = waiting.flatMap((r) => {
    const rate = billRateOf(project, members, r.user_id)
    return rate === null ? [] : [entry(r, rate)]
  })
  return {
    projectId: project.id,
    code: project.code,
    name: project.name,
    status: project.status as ProjectBudgetDto['status'],
    currencyCode: currency,
    budgetHours: project.budget_hours,
    usedHours: hoursText(used),
    pendingHours: hoursText(sumHours(rows.filter((r) => r.status === 'submitted').map((r) => r.hours))),
    hoursPercent: project.budget_hours ? usedPercent(used.value, hours(project.budget_hours).value) : null,
    budgetAmount: project.budget_amount,
    cost: cost.toDecimalString(),
    amountPercent: project.budget_amount ? usedPercent(cost.amount, Money.parse(project.budget_amount, currency).amount) : null,
    alertPercent,
    unratedHours: hoursText(sumHours(costs.filter((c) => c.rate === null).map((c) => c.row.hours))),
    invoicedAmount: sumMoney([...invoiced, ...itemAmounts(project, items, true)], currency).toDecimalString(),
    unbilledHours: hoursText(sumHours(waiting.map((r) => r.hours))),
    unbilledAmount: sumMoney([...timeLines(priced, currency).map((l) => l.amount), ...itemAmounts(project, items, false)], currency).toDecimalString(),
  }
}

const load = async (t: ProjectAppTables, project: ProjectRow) =>
  budgetOf(project, await t.timesheets.find({ project_id: project.id }), await t.members.find({ project_id: project.id }), 0, await loadItems(t, project.id))

/** Kullanımın yüzdesi: saat ve tutar bütçesinden hangisi ilerideyse. */
const reached = (b: ProjectBudgetDto) => Math.max(b.hoursPercent ?? 0, b.amountPercent ?? 0)

/**
 * Onaydan önce çağrılır; dönen işlev onaydan sonra eşiği geçen projenin yöneticisine haber verir. Onaylayan çoğu
 * zaman yöneticinin kendisidir, bu yüzden bildirim ona da gider.
 */
export async function watchBudgets(t: ProjectAppTables, ctx: HandlerContext, projectIds: readonly string[]): Promise<() => Promise<void>> {
  const { budgetAlert } = await loadSettings(t.settings)
  const before = await Promise.all(
    [...new Set(projectIds)].map(async (id) => {
      const project = (await t.projects.findOne({ id }))!
      return { project, percent: reached(await load(t, project)) }
    })
  )
  return async () => {
    for (const { project, percent } of before) {
      const now = reached(await load(t, project))
      const crossed = [100, budgetAlert].find((limit) => limit > 0 && percent < limit && now >= limit)
      if (!crossed) continue
      await ctx.notifications.notify([project.manager_user_id], {
        kind: 'project.budget-alert',
        title: crossed === 100 ? sourceText('Proje bütçesi doldu') : sourceText('Proje bütçesinin %{crossed} kadarı kullanıldı', { crossed }),
        body: `${project.code} · ${project.name}: %${now}`,
        link: `/project/projects/${project.id}`,
        resource: { type: 'project.project', id: project.id },
        includeActor: true,
      })
    }
  }
}

export function budgetQueryHandlers(t: ProjectAppTables) {
  const list: QueryHandlerRegistration<{ projectId?: string }, ProjectBudgetDto[]> = {
    query: ListProjectBudgets,
    access: { permission: 'project.project.read' },
    validate(input) {
      const r = new InputReader(input)
      const projectId = r.text('projectId', { pattern: ID })
      r.done()
      return projectId ? { projectId } : {}
    },
    async handle(input, ctx) {
      const projects = (await t.projects.find(input.projectId ? { id: input.projectId } : {}, { orderBy: [['code', 'asc']] })).filter(await visibleProject(ctx, t))
      const [times, members, seesCost, { budgetAlert }] = await Promise.all([
        t.timesheets.find(input.projectId ? { project_id: input.projectId } : {}),
        t.members.find(input.projectId ? { project_id: input.projectId } : {}),
        ctx.can('project.cost.read'),
        loadSettings(t.settings),
      ])
      const items = await loadItems(t, input.projectId)
      const byProject = Map.groupBy(times, (r) => r.project_id)
      return projects.map((p) => {
        const b = budgetOf(p, byProject.get(p.id) ?? [], members, budgetAlert, itemsOf(items, p.id))
        return seesCost ? b : { ...b, cost: null, amountPercent: null, unratedHours: null }
      })
    },
  }
  return [list]
}
