/** Satış ekipleri, aylık hedefler ve hedef gerçekleşme raporu (Modül Kitapçığı sales, "Raporlar"). */
import { AuthenticationError, Money, ratio, __ } from '@atlas/kernel'
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetTargetPerformance,
  ListMonthlyTargets,
  ListSalesTeamMembers,
  type MonthlyTargetDto,
  type SalesTeamMembersDto,
  type TargetPerformanceDto,
} from '../contracts/index.ts'
import { percentText } from '../domain/sales.ts'
import { LOCAL_CURRENCY, READ_ALL, type SalesDeps } from './deps.ts'
import { documentScope } from './documents.ts'
import { localSubtotal } from './margin.ts'
import { ledUserIds, teamByUser } from './team-scope.ts'

const money = (t: string) => Money.parse(t || '0', LOCAL_CURRENCY)
const sum = (items: readonly Money[]) => items.reduce((s, m) => s.add(m), Money.zero(LOCAL_CURRENCY))
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

async function monthlyTargets(deps: SalesDeps, year: number): Promise<MonthlyTargetDto[]> {
  const targets = await deps.t.targets.find({ year })
  if (!targets.length) return []
  const lines = Map.groupBy(await deps.t.targetLines.select({ where: { target_id: { in: targets.map((t) => t.id) } } }), (l) => l.target_id)
  return targets.map((t) => ({
    scope: t.scope as 'team' | 'user',
    teamId: t.team_id,
    userId: t.user_id,
    months: MONTHS.map((m) => (lines.get(t.id) ?? []).find((l) => l.month === m)?.revenue ?? '0'),
  }))
}

const readYear = (r: InputReader) => r.int('year', { required: true, min: 2000, max: 2100 }) ?? 0

export function performanceQueryHandlers(deps: SalesDeps) {
  const members: QueryHandlerRegistration<Record<string, never>, SalesTeamMembersDto[]> = {
    query: ListSalesTeamMembers,
    access: { public: true },
    async handle(_input, ctx) {
      if (!ctx.principal) throw new AuthenticationError(__('Kimlik doğrulaması gerekli.'))
      const [teams, byUser] = await Promise.all([
        deps.t.teams.find({ active: 1 }, { orderBy: [['name', 'asc']] }),
        teamByUser(deps.t),
      ])
      return teams.map((t) => ({
        teamId: t.id,
        code: t.code,
        name: t.name,
        leaderId: t.leader_id,
        userIds: [...byUser].filter(([, teamId]) => teamId === t.id).map(([userId]) => userId),
      }))
    },
  }
  const targets: QueryHandlerRegistration<{ year: number }, MonthlyTargetDto[]> = {
    query: ListMonthlyTargets,
    access: { permission: 'sales.target.read' },
    validate(input) {
      const r = new InputReader(input)
      const year = readYear(r)
      r.done()
      return { year }
    },
    handle: ({ year }) => monthlyTargets(deps, year),
  }
  const performance: QueryHandlerRegistration<{ year: number; scope: 'team' | 'user' }, TargetPerformanceDto> = {
    query: GetTargetPerformance,
    access: { permission: 'sales.report.read' },
    validate(input) {
      const r = new InputReader(input)
      const year = readYear(r)
      const scope = r.text('scope', { required: true, pattern: /^(team|user)$/ }) as 'team' | 'user'
      r.done()
      return { year, scope }
    },
    async handle({ year, scope }, ctx) {
      const me = ctx.principal?.userId
      const all = ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))
      const [byUser, teams, users, visible, planned, orders] = await Promise.all([
        teamByUser(deps.t),
        deps.t.teams.find({}),
        deps.refs.users(),
        documentScope(ctx, deps.t),
        monthlyTargets(deps, year),
        deps.t.orders.select({ where: { status: { in: ['confirmed', 'done'] }, document_date: { from: `${year}-01-01`, before: `${year + 1}-01-01` } } }),
      ])
      // Yalnızca kendi kayıtlarını gören kişi kendi hedefini, ekip lideri ekibininkini de görür.
      const mine = new Set(me ? [me, ...(await ledUserIds(deps.t, me))] : [])
      const led = new Set(teams.filter((t) => me && t.leader_id === me).map((t) => t.id))
      const allowed = (key: string) => all || (scope === 'team' ? led.has(key) : mine.has(key))
      const actual = new Map<string, Money[]>()
      for (const o of orders) {
        if (!visible(o) || !o.sales_rep_user_id) continue
        const key = scope === 'user' ? o.sales_rep_user_id : (o.team_id ?? byUser.get(o.sales_rep_user_id))
        if (!key || !allowed(key)) continue
        const months = actual.get(key) ?? MONTHS.map(() => Money.zero(LOCAL_CURRENCY))
        const i = Number(o.document_date.slice(5, 7)) - 1
        months[i] = months[i]!.add(localSubtotal(o, { line_subtotal: o.subtotal }))
        actual.set(key, months)
      }
      const target = new Map(
        planned
          .filter((t) => t.scope === scope)
          .map((t) => [(scope === 'team' ? t.teamId : t.userId) ?? '', t.months.map(money)] as const)
          .filter(([key]) => allowed(key))
      )
      const names = new Map(scope === 'team' ? teams.map((t) => [t.id, t.name]) : users.map((u) => [u.id, u.name]))
      const rows = [...new Set([...target.keys(), ...actual.keys()])].map((key) => {
        const [t, a] = [target.get(key), actual.get(key)]
        const [totalTarget, totalActual] = [sum(t ?? []), sum(a ?? [])]
        return {
          key,
          label: names.get(key) ?? __('Pasif kayıt'),
          months: MONTHS.map((month, i) => ({
            month,
            target: t?.[i]?.toDecimalString() ?? '0',
            actual: a?.[i]?.toDecimalString() ?? '0',
          })),
          target: totalTarget.toDecimalString(),
          actual: totalActual.toDecimalString(),
          percent: totalTarget.amount > 0 ? percentText(ratio(Math.max(0, totalActual.amount), totalTarget.amount)) : '',
        }
      })
      return { year, scope, rows: rows.sort((x, y) => x.label.localeCompare(y.label, 'tr')) }
    },
  }
  return [members, targets, performance]
}
