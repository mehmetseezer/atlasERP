/** Bordro çalışma alanı: sıradaki dönem, engeller, onay, giren ve çıkanlar, yenilenecek parametreler. */
import { localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPayrollOverview, ParameterNameOptions, type PayrollOverviewDto } from '../contracts/index.ts'
import { addMonths, monthEnd } from '../domain/calendar.ts'
import type { PayrollDeps } from './deps.ts'
import { legalReader } from './legal-values.ts'
import { checkPeriod } from './payroll-run.ts'
import { monthPeople } from './timesheet-fill.ts'

export const overviewHandler = (deps: PayrollDeps): QueryHandlerRegistration<Record<string, never>, PayrollOverviewDto> => ({
  query: GetPayrollOverview,
  access: { permission: 'payroll.workspace.read' },
  async handle(_input, ctx) {
    const { t } = deps
    const today = localDate(ctx.now())
    const month = today.slice(0, 7)
    const everyone = (await ctx.can('hr.employee.read-all')) && (await ctx.can('hr.employment.read')) && (await ctx.can('hr.leave-request.read-all'))
    const periods = (await ctx.can('payroll.period.read')) ? await t.periods.select({ where: { status: { not: 'posted' } }, orderBy: [['month', 'asc']] }) : []
    const next = periods[0]
    const people = everyone ? await monthPeople(deps, month) : []
    const inMonth = (date: string | null) => date?.startsWith(month)
    const read = await legalReader(t)
    const [now, later] = [read(today), read(monthEnd(addMonths(`${month}-01`, 1).slice(0, 7)))]
    const known = new Set((await t.parameters.find()).map((p) => p.name))
    const codes = ParameterNameOptions.map((o) => o.value)
    // Bir kez girilmiş parametrenin gelecek ay geçerli değeri yoksa hesap durur.
    const expiring = new Set([...now.missing(codes), ...later.missing(codes)].filter((c) => known.has(c)))
    return {
      period: next ? { id: next.id, number: next.number, month: next.month, status: next.status } : null,
      check: next && everyone ? await checkPeriod(deps, ctx, next) : null,
      pendingApprovals: periods.filter((p) => p.status === 'pending_approval').length,
      hired: people.flatMap((p) => p.employments.filter((e) => inMonth(e.startDate)).map((e) => ({ name: p.name, date: e.startDate }))),
      left: people.flatMap((p) => p.employments.filter((e) => inMonth(e.endDate)).map((e) => ({ name: p.name, date: e.endDate! }))),
      expiring: ParameterNameOptions.filter((o) => expiring.has(o.value)).map((o) => o.label),
    }
  },
})
