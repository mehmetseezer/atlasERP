/** Proje · Bütçe takibi: projelerin süre ve maliyet bütçesi, faturalanan ve faturalanmamış iş. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListProjectBudgets, ProjectMachine } from '../../../contracts/index.ts'
import { hourText, moneyText } from '../time-view.ts'

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const all = ctx.query.all === '1'
  const [budgets, seesCost] = await Promise.all([ctx.queries.ask(ListProjectBudgets, {}), ctx.can('project.cost.read')])
  const badge = (percent: number | null, alert: number) =>
    percent === null ? null : { text: `%${percent}`, variant: percent >= 100 ? 'danger' : alert && percent >= alert ? 'warning' : 'success' }
  return respond.view('project::budgets', {
    seesCost,
    all,
    rows: budgets
      .filter((b) => all || (b.status !== 'done' && b.status !== 'cancelled'))
      .map((b) => ({
        href: ctx.url('projects.show', { id: b.projectId }),
        name: `${b.code} · ${b.name}`,
        status: ProjectMachine.states.find((s) => s.id === b.status)?.label ?? b.status,
        usedHours: hourText(b.usedHours),
        budgetHours: hourText(b.budgetHours),
        hours: badge(b.hoursPercent, b.alertPercent),
        cost: moneyText(b.cost, b.currencyCode),
        budgetAmount: moneyText(b.budgetAmount, b.currencyCode),
        amount: badge(b.amountPercent, b.alertPercent),
        unrated: b.unratedHours !== null && Number(b.unratedHours) > 0,
        invoiced: moneyText(b.invoicedAmount, b.currencyCode),
        unbilled: moneyText(b.unbilledAmount, b.currencyCode),
      })),
    links: { toggle: ctx.url('budgets.index') + (all ? '' : '?all=1') },
  })
}
