/**
 * Aylık satış tahmini (Modül Kitapçığı crm, "Raporlar"): açık fırsatlar beklenen kapanış ayına, kazanılanlar kapandıkları aya
 * yazılır. Hedefler sales modülündedir.
 */
import { Money } from '@atlas/kernel'
import { InputReader, shiftMonth, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetSalesForecast, OpportunityMachine, type ForecastCellDto, type ForecastDto, type ForecastGroup } from '../contracts/index.ts'
import { toOpportunity, visibleOpportunity, type OpportunityRow } from './opportunity.ts'
import type { SalesTeam, TeamDirectory } from './team-directory.ts'

export interface MonthlyTarget {
  readonly scope: 'team' | 'user'
  readonly teamId: string | null
  readonly userId: string | null
  readonly months: readonly string[]
}
export interface TargetSource {
  /** Yılın hedefleri; görme izni yoksa undefined */
  ofYear(year: number): Promise<readonly MonthlyTarget[] | undefined>
}

type Input = { from: string; months: number; group: ForecastGroup }
const CURRENCY = 'TRY'
const OPEN: readonly string[] = OpportunityMachine.editable
const parse = (value: string | null) => Money.parse(value ?? '0', CURRENCY)
const sum = (values: ReadonlyArray<string | null>) => values.reduce((total, v) => total.add(parse(v)), Money.zero(CURRENCY)).toDecimalString()

interface Entry {
  readonly key: string
  readonly month: number
  readonly open: boolean
  readonly revenue: string | null
  readonly weighted: string | null
}

function cell(entries: readonly Entry[], target: string | null): ForecastCellDto {
  const open = entries.filter((e) => e.open)
  const [weighted, won] = [sum(open.map((e) => e.weighted)), sum(entries.filter((e) => !e.open).map((e) => e.revenue))]
  return { count: open.length, pipeline: sum(open.map((e) => e.revenue)), weighted, won, forecast: sum([weighted, won]), target }
}

/** Kişi → ekibi; lider başka ekibin üyesi değilse yönettiği ekipten sayılır (sales ile aynı kural). */
function teamOfUser(teams: readonly SalesTeam[]): Map<string, string> {
  const map = new Map(teams.flatMap((t) => t.userIds.map((u) => [u, t.teamId] as const)))
  for (const t of teams) if (t.leaderId && !map.has(t.leaderId)) map.set(t.leaderId, t.teamId)
  return map
}

export function forecastQueryHandlers(directory: TeamDirectory, table: ScopedTable<OpportunityRow>, targets: TargetSource) {
  const forecast: QueryHandlerRegistration<Input, ForecastDto> = {
    query: GetSalesForecast,
    access: { permission: 'crm.opportunity.report' },
    validate(input) {
      const r = new InputReader(input)
      const from = r.text('from', { required: true, pattern: /^\d{4}-(0[1-9]|1[0-2])$/ }) ?? ''
      const months = r.int('months', { required: true, min: 1, max: 12 }) ?? 1
      const group = (r.text('group', { required: true, pattern: /^(total|team|owner)$/ }) ?? 'total') as ForecastGroup
      r.done()
      return { from, months, group }
    },
    async handle(input, ctx) {
      const months = Array.from({ length: input.months }, (_, i) => shiftMonth(input.from, i))
      const [first, last] = [`${months[0]!}-01`, `${months.at(-1)!}-31`]
      const [teams, visible, seesAll] = [await directory.teams(), await visibleOpportunity(ctx, directory), ctx.principal?.kind === 'system' || (await ctx.can('crm.opportunity.read-all'))]
      const teamOf = teamOfUser(teams)
      const rows = (await table.select({ where: { status: { in: [...OPEN, 'won'] } } })).filter(visible).map(toOpportunity)
      const open = rows.filter((o) => OPEN.includes(o.status))
      const keyOf = (ownerId: string | null) => (input.group === 'total' || !ownerId ? '' : input.group === 'owner' ? ownerId : (teamOf.get(ownerId) ?? ''))
      const entries = rows.flatMap((o): Entry[] => {
        const isOpen = OPEN.includes(o.status)
        const month = months.indexOf(((isOpen ? o.expectedClose : o.closedOn) ?? '').slice(0, 7))
        return month < 0 ? [] : [{ key: keyOf(o.ownerId), month, open: isOpen, revenue: o.expectedRevenue, weighted: o.weightedRevenue }]
      })

      // Hedefler: tümünü göremeyen kullanıcıya yalnızca kendisinin ve yönettiği ekiplerin hedefi.
      const me = ctx.principal?.userId
      const led = me ? await directory.ledBy(me) : []
      const ownTeams = new Set(teams.filter((t) => t.leaderId === me).map((t) => t.teamId))
      const byYear = new Map<string, readonly MonthlyTarget[] | undefined>()
      for (const year of new Set(months.map((m) => m.slice(0, 4)))) byYear.set(year, await targets.ofYear(Number(year)))
      const shown = (t: MonthlyTarget) => seesAll || (t.scope === 'team' ? ownTeams.has(t.teamId ?? '') : t.userId === me || led.includes(t.userId ?? ''))
      /** Ayın hedefi. Ekip hedefi varsa toplam ekiplerden, yoksa kişilerden gelir: ikisi toplanırsa hedef iki kez sayılır. */
      const targetOf = (month: string, key: string | undefined): string | null => {
        const all = (byYear.get(month.slice(0, 4)) ?? []).filter(shown)
        const teamTargets = all.filter((t) => t.scope === 'team')
        const own =
          key === undefined
            ? teamTargets.length
              ? teamTargets
              : all
            : input.group === 'team'
              ? teamTargets.filter((t) => t.teamId === key)
              : all.filter((t) => t.scope === 'user' && t.userId === key)
        return own.length ? sum(own.map((t) => t.months[Number(month.slice(5)) - 1] ?? '0')) : null
      }
      const line = (key: string | undefined) => {
        const mine = key === undefined ? entries : entries.filter((e) => e.key === key)
        const goals = months.map((m) => targetOf(m, key))
        return {
          months: months.map((_, i) => cell(mine.filter((e) => e.month === i), goals[i]!)),
          total: cell(mine, goals.some((g) => g !== null) ? sum(goals) : null),
        }
      }
      const targeted =
        input.group === 'total' ? [] : [...byYear.values()].flatMap((list) => (list ?? []).filter(shown).flatMap((t) => (input.group === 'team' ? (t.teamId ?? []) : (t.userId ?? []))))
      const keys = input.group === 'total' ? [] : [...new Set([...entries.map((e) => e.key), ...targeted])]
      return {
        months,
        rows: keys
          .map((key) => ({ key, label: teams.find((t) => t.teamId === key)?.name ?? null, ...line(key) }))
          .sort((a, b) => parse(b.total.forecast).compare(parse(a.total.forecast))),
        total: line(undefined),
        left: {
          overdue: open.filter((o) => o.expectedClose && o.expectedClose < first).length,
          undated: open.filter((o) => !o.expectedClose).length,
          incomplete: open.filter((o) => o.expectedClose && o.expectedClose >= first && o.expectedClose <= last && o.weightedRevenue === null).length,
        },
      }
    },
  }
  return [forecast]
}
