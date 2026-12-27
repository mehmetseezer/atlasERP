/** Bilanço ve gelir tablosu (Modül Kitapçığı accounting, "Raporlar"; ADR-0038). */
import { __ } from '@atlas/kernel'
import type { Money } from '@atlas/kernel'
import type { QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetBalanceSheet,
  GetIncomeStatement,
  type BalanceSheetCompareDto,
  type BalanceSheetDto,
  type IncomeStatementDto,
  type ReportRangeInput,
  type StatementRowDto,
} from '../contracts/index.ts'
import { ZERO } from '../domain/ledger.ts'
import {
  balanceSheetRows,
  incomeRows,
  statementAmounts,
  yearBefore,
  type StatementAmounts,
  type StatementRow,
} from '../domain/statements.ts'
import type { YearEndStep } from '../domain/year-end.ts'
import { accountMap, isYearEnd, openingMissing, readLines, resolveRange, type BookLine, type Range } from './book.ts'
import { DATE, today, validator, type AccountingDeps } from './deps.ts'
import { readRange } from './reports.ts'
import type { AccountRow } from './rows.ts'

const REPORT = { permission: 'accounting.report.read' } as const

/** Sonucu 590/591'e taşıyan fiş gelir tablosunu, bilanço hesaplarını kapatan fiş bilançoyu boşaltır. */
export const INCOME_EXCLUDES: readonly YearEndStep[] = ['result', 'closing']
const BALANCE_EXCLUDES: readonly YearEndStep[] = ['closing']

export const amountsOfLines = (lines: Iterable<BookLine>, centerTypes: ReadonlyMap<string, string>): StatementAmounts =>
  statementAmounts(
    [...lines].map((l) => ({
      code: l.account.code,
      centerType: centerTypes.get(l.row.cost_center_id ?? '') ?? '',
      balance: l.debit.subtract(l.credit),
    }))
  )
export const centerTypesOf = async (deps: AccountingDeps) =>
  new Map((await deps.t.costCenters.find({})).map((c) => [c.id, c.type as string]))

const toRow = (r: StatementRow): StatementRowDto => ({
  kind: r.kind,
  code: r.code,
  label: r.label,
  current: r.amounts[0]!.toDecimalString(),
  previous: r.amounts[1]?.toDecimalString() ?? null,
})

/** Normalinin tersine bakiye: kasa eksi, cari alacaklı müşteri, borçlu satıcı… */
export function reversedBalances(lines: Iterable<BookLine>): BalanceSheetDto['reversed'] {
  const slots = new Map<string, { account: AccountRow; balance: Money }>()
  for (const l of lines) {
    if (!/^[1-5]/.test(l.account.code)) continue
    const key = `${l.account.id}|${l.account.requires_partner ? (l.row.partner_id ?? '') : ''}`
    const s = slots.get(key)
    slots.set(key, { account: l.account, balance: (s?.balance ?? ZERO).add(l.debit).subtract(l.credit) })
  }
  const found = new Map<string, { account: AccountRow; count: number; amount: Money }>()
  for (const { account, balance } of slots.values()) {
    const against = account.normal_balance === 'debit' ? balance.negate() : balance
    if (against.isZero() || against.isNegative()) continue
    const f = found.get(account.id)
    found.set(account.id, { account, count: (f?.count ?? 0) + 1, amount: (f?.amount ?? ZERO).add(against) })
  }
  return [...found.values()]
    .sort((a, b) => (a.account.code < b.account.code ? -1 : 1))
    .map(({ account, count, amount }) => ({
      accountCode: account.code,
      accountName: account.name,
      partnerCount: account.requires_partner ? count : 0,
      amount: amount.toDecimalString(),
    }))
}

export function statementHandlers(deps: AccountingDeps) {
  /** Geçen yılın aralığı; mali yılı açılmamışsa karşılaştırma yapılmaz. */
  const previousRange = async (from: string, to: string): Promise<Range | undefined> => {
    const year = await deps.t.years.findOne({ year: Number(to.slice(0, 4)) })
    return year && { year, from, to }
  }
  const nameOf = (accounts: ReadonlyMap<string, AccountRow>) => {
    const names = new Map([...accounts.values()].map((a) => [a.code, a.name]))
    return (code: string) => names.get(code) ?? code
  }

  const balance: QueryHandlerRegistration<{ date?: string; compare?: BalanceSheetCompareDto }, BalanceSheetDto> = {
    query: GetBalanceSheet,
    access: REPORT,
    validate: validator((r) => {
      const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      const compare = (r.text('compare') || undefined) as BalanceSheetCompareDto | undefined
      if (compare && !['year_end', 'same_date', 'none'].includes(compare))
        r.issues.push({ path: 'compare', message: __('geçersiz') })
      return { ...(date ? { date } : {}), ...(compare ? { compare } : {}) }
    }),
    async handle(input, ctx) {
      // Bugünün mali yılı yoksa son mali yılın sonu.
      const fallback = await resolveRange(deps, ctx, {})
      const now = today(ctx)
      const date = input.date ?? (now <= fallback.to ? now : fallback.to)
      const range = input.date ? await resolveRange(deps, ctx, { to: date }) : { ...fallback, from: fallback.year.start_date, to: date }
      const compare = input.compare ?? 'year_end'
      const before = compare === 'same_date' ? yearBefore(date) : `${range.year.year - 1}-12-31`
      const previous = compare === 'none' ? undefined : await previousRange(`${before.slice(0, 4)}-01-01`, before)
      const [accounts, centers] = [await accountMap(deps), await centerTypesOf(deps)]
      const read = async (r: Range) =>
        (await readLines(deps, r, accounts)).filter((l) => !isYearEnd(l, BALANCE_EXCLUDES))
      const lines = await read(range)
      const columns = [amountsOfLines(lines, centers)]
      if (previous) columns.push(amountsOfLines(await read(previous), centers))
      const { assets, liabilities } = balanceSheetRows(columns, nameOf(accounts))
      const [a, l] = [assets.at(-1)!.amounts, liabilities.at(-1)!.amounts]
      return {
        date,
        previousDate: previous ? before : null,
        openingMissing: await openingMissing(deps, range.year),
        assets: assets.map(toRow),
        liabilities: liabilities.map(toRow),
        isBalanced: a.every((m, i) => m.equals(l[i]!)),
        isClosed: range.year.status === 'closed',
        unreflectedCosts: columns[0]!.unreflected.toDecimalString(),
        reversed: reversedBalances(lines),
      }
    },
  }

  const income: QueryHandlerRegistration<ReportRangeInput & { compare?: boolean }, IncomeStatementDto> = {
    query: GetIncomeStatement,
    access: REPORT,
    validate: validator((r) => ({ ...readRange(r), compare: r.bool('compare') ?? true })),
    async handle(input, ctx) {
      const asked = await resolveRange(deps, ctx, input)
      const range = input.from || input.to ? asked : { ...asked, from: asked.year.start_date }
      // Ay sonu ay sonuyla karşılaştırılır: 28 Şubat 2025 ↔ 29 Şubat 2024.
      const to = yearBefore(range.to)
      const leap = new Date(Date.UTC(Number(to.slice(0, 4)), 1, 29)).getUTCMonth() === 1
      const previous = input.compare
        ? await previousRange(yearBefore(range.from), leap ? to.replace(/-02-28$/, '-02-29') : to)
        : undefined
      const [accounts, centers] = [await accountMap(deps), await centerTypesOf(deps)]
      const read = async (r: Range) =>
        amountsOfLines(
          (await readLines(deps, r, accounts)).filter((l) => !l.before && !isYearEnd(l, INCOME_EXCLUDES)),
          centers
        )
      const columns = [await read(range), ...(previous ? [await read(previous)] : [])]
      return {
        from: range.from,
        to: range.to,
        previousFrom: previous?.from ?? null,
        previousTo: previous?.to ?? null,
        rows: incomeRows(columns, nameOf(accounts)).map(toRow),
        unreflectedCosts: columns[0]!.unreflected.toDecimalString(),
      }
    },
  }
  return { queries: [balance, income] }
}
