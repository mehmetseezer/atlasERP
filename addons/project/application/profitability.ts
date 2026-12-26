/** Kârlılık (Modül Kitapçığı project): faturalanan gelir, zaman ve masraf maliyeti, kâr oranı ve kalan bütçe. */
import { Money } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListProfitability, type ProfitabilityDto } from '../contracts/index.ts'
import { visibleProject } from './access.ts'
import { budgetOf, expenseCost, itemsOf, loadItems } from './budget.ts'
import type { ProjectAppTables } from './rows.ts'

/** Sipariş numarası → faturalanan tutar; okunamayan sipariş yer almaz. */
export type OrderRevenue = (orderNos: readonly string[]) => Promise<ReadonlyMap<string, string>>

/** Kârın gelire oranı, tek ondalık: 12,5 → "12.5" */
export function marginOf(profit: Money, revenue: Money): string | null {
  if (revenue.isZero() || revenue.isNegative()) return null
  const tenths = (BigInt(profit.amount) * 1000n) / BigInt(revenue.amount)
  const digits = String(tenths < 0n ? -tenths : tenths).padStart(2, '0')
  return `${tenths < 0n ? '-' : ''}${digits.slice(0, -1)}.${digits.slice(-1)}`
}

export function profitabilityQueryHandlers(t: ProjectAppTables, orderRevenue: OrderRevenue) {
  const list: QueryHandlerRegistration<{ projectId?: string }, ProfitabilityDto[]> = {
    query: ListProfitability,
    access: { permission: 'project.cost.read' },
    validate(input) {
      const r = new InputReader(input)
      const projectId = r.text('projectId', { pattern: ID }) || undefined
      r.done()
      return projectId ? { projectId } : {}
    },
    async handle({ projectId }, ctx) {
      const projects = (await t.projects.find(projectId ? { id: projectId } : {}, { orderBy: [['code', 'asc']] })).filter(await visibleProject(ctx, t))
      const where = projectId ? { project_id: projectId } : {}
      const times = Map.groupBy(await t.timesheets.find(where), (r) => r.project_id)
      const members = await t.members.find(where)
      const items = await loadItems(t, projectId)
      const orders = await orderRevenue(projects.flatMap((p) => p.sales_order_ref || []))
      return projects.map((p) => {
        const own = itemsOf(items, p.id)
        const b = budgetOf(p, times.get(p.id) ?? [], members, 0, own)
        const money = (v: string) => Money.parse(v, p.currency_code)
        const cost = money(b.cost!)
        const expenses = expenseCost(own.expenses, p.currency_code)
        const fromOrder = p.sales_order_ref ? orders.get(p.sales_order_ref) : '0'
        const revenue = fromOrder === undefined ? null : money(b.invoicedAmount).add(money(fromOrder))
        const profit = revenue && revenue.subtract(cost)
        return {
          projectId: p.id,
          code: p.code,
          name: p.name,
          status: b.status,
          currencyCode: p.currency_code,
          contractAmount: p.contract_amount,
          revenue: revenue && revenue.toDecimalString(),
          timeCost: cost.subtract(expenses).toDecimalString(),
          expenseCost: expenses.toDecimalString(),
          cost: cost.toDecimalString(),
          profit: profit && profit.toDecimalString(),
          marginPercent: revenue && marginOf(profit!, revenue),
          budgetAmount: p.budget_amount,
          remainingBudget: p.budget_amount && money(p.budget_amount).subtract(cost).toDecimalString(),
          unbilledAmount: b.unbilledAmount,
          unratedHours: b.unratedHours!,
        }
      })
    },
  }
  return [list]
}
