/** Defterler, hesap ekstresi, hesap bakiyesi ve mizan (Modül Kitapçığı accounting, "Raporlar"; kabul 4 ve 8). */
import { NotFoundError, type Money, __ } from '@atlas/kernel'
import { ID, type InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetAccountBalance,
  GetAccountStatement,
  GetGeneralLedger,
  GetJournalBook,
  GetReportLookups,
  GetTrialBalance,
  type AccountBalanceDto,
  type AccountStatementDto,
  type GeneralLedgerDto,
  type JournalBookDto,
  type LedgerSectionDto,
  type ReportRangeDto,
  type ReportRangeInput,
  type TrialBalanceDto,
  type TrialBalanceLevelDto,
  type TrialBalanceRowDto,
} from '../contracts/index.ts'
import { totals } from '../domain/entry.ts'
import { ZERO, isUnder, mainCodeOf, sides, summarize, type Summary } from '../domain/ledger.ts'
import { CLOSING_STEPS } from '../domain/year-end.ts'
import { accountMap, isYearEnd, openingMissing, readLines, resolveRange, yearEntries, type BookLine, type Range } from './book.ts'
import { withDescendants } from './cost-centers.ts'
import { DATE, validator, type AccountingDeps } from './deps.ts'
import type { AccountRow } from './rows.ts'

const REPORT = { permission: 'accounting.report.read' } as const
const text = (m: Money) => m.toDecimalString()

export function readRange(r: InputReader): ReportRangeInput {
  const from = r.text('from', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  const to = r.text('to', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
}
const readCode = (r: InputReader) =>
  r.text('accountCode', { required: true, pattern: /^[\d.]{1,40}$/, patternMessage: __('geçersiz hesap kodu') }) ?? ''
const readPartner = (r: InputReader) => {
  const partnerId = r.text('partnerId', { pattern: ID, patternMessage: __('cari bulunamadı') })
  return partnerId ? { partnerId } : {}
}

const rangeOf = async (deps: AccountingDeps, { from, to, year }: Range): Promise<ReportRangeDto> => ({
  from,
  to,
  openingMissing: await openingMissing(deps, year),
})

function amountsOf(s: Summary) {
  const balance = sides(s.balance)
  return {
    debit: s.debit,
    credit: s.credit,
    totalDebit: s.totalDebit,
    totalCredit: s.totalCredit,
    balanceDebit: balance.debit,
    balanceCredit: balance.credit,
  }
}
type Amounts = ReturnType<typeof amountsOf>
const KEYS = ['debit', 'credit', 'totalDebit', 'totalCredit', 'balanceDebit', 'balanceCredit'] as const
const amountTexts = (a: Amounts) =>
  Object.fromEntries(KEYS.map((k) => [k, text(a[k])])) as Record<(typeof KEYS)[number], string>

/** Satırları anahtara göre toplar; ilk görülme sırası korunur. */
function groupBy(lines: Iterable<BookLine>, key: (l: BookLine) => string): Map<string, BookLine[]> {
  const groups = new Map<string, BookLine[]>()
  for (const l of lines) {
    const k = key(l)
    const group = groups.get(k)
    if (group) group.push(l)
    else groups.set(k, [l])
  }
  return groups
}

export function reportHandlers(deps: AccountingDeps) {
  /** Hesap ve alt hesapları; hesap yoksa hata */
  const subtree = (accounts: ReadonlyMap<string, AccountRow>, code: string) => {
    const root = [...accounts.values()].find((a) => a.code === code)
    if (!root) throw new NotFoundError(__('{code} hesabı bulunamadı.', { code }))
    return { root, leaves: [...accounts.values()].filter((a) => a.level >= 3 && isUnder(a.code, code)) }
  }
  const costCenterCodes = async () => new Map((await deps.t.costCenters.find({})).map((c) => [c.id, c.code]))

  function section(account: AccountRow, lines: readonly BookLine[], centers: ReadonlyMap<string, string>): LedgerSectionDto {
    const s = summarize(lines)
    let balance = s.opening
    return {
      accountCode: account.code,
      accountName: account.name,
      opening: text(s.opening),
      debit: text(s.debit),
      credit: text(s.credit),
      balance: text(s.balance),
      lines: lines
        .filter((l) => !l.before)
        .map((l) => {
          balance = balance.add(l.debit).subtract(l.credit)
          return {
            entryId: l.entry.id,
            entryNo: l.entry.number ?? '',
            date: l.entry.date,
            accountCode: l.account.code,
            description: l.entry.description,
            lineDescription: l.row.description,
            partnerName: l.row.partner_name,
            costCenterCode: centers.get(l.row.cost_center_id ?? '') ?? '',
            documentNo: l.row.document_no,
            debit: text(l.debit),
            credit: text(l.credit),
            balance: text(balance),
          }
        }),
    }
  }

  const balance: QueryHandlerRegistration<
    { accountCode: string; from: string; to: string; partnerId?: string },
    AccountBalanceDto
  > = {
    query: GetAccountBalance,
    access: REPORT,
    validate: validator((r) => {
      const date = (key: string) =>
        r.text(key, { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      return { accountCode: readCode(r), from: date('from'), to: date('to'), ...readPartner(r) }
    }),
    async handle(input, ctx) {
      const range = await resolveRange(deps, ctx, input)
      const accounts = await accountMap(deps)
      const { root, leaves } = subtree(accounts, input.accountCode)
      const lines = await readLines(deps, range, accounts, leaves)
      const s = summarize(input.partnerId ? lines.filter((l) => l.row.partner_id === input.partnerId) : lines)
      return {
        accountCode: root.code,
        accountName: root.name,
        from: range.from,
        to: range.to,
        opening: text(s.opening),
        debit: text(s.debit),
        credit: text(s.credit),
        balance: text(s.balance),
      }
    },
  }

  const journal: QueryHandlerRegistration<ReportRangeInput, JournalBookDto> = {
    query: GetJournalBook,
    access: REPORT,
    validate: validator(readRange),
    async handle(input, ctx) {
      const range = await resolveRange(deps, ctx, input)
      const [accounts, centers] = [await accountMap(deps), await costCenterCodes()]
      const lines = groupBy(
        (await readLines(deps, range, accounts)).filter((l) => !l.before),
        (l) => l.entry.id
      )
      const entries = (await yearEntries(deps, range.year, range.to))
        .map((e, i) => ({ e, no: i + 1 }))
        .filter(({ e }) => e.date >= range.from)
      const sum = totals(entries.map(({ e }) => ({ debit: e.total_debit, credit: e.total_credit })))
      return {
        ...(await rangeOf(deps, range)),
        totalDebit: text(sum.debit),
        totalCredit: text(sum.credit),
        entries: entries.map(({ e, no }) => ({
          id: e.id,
          number: e.number ?? '',
          journalNo: no,
          isFinal: e.journal_no !== null,
          date: e.date,
          type: e.type,
          description: e.description,
          debit: e.total_debit,
          credit: e.total_credit,
          lines: (lines.get(e.id) ?? []).map(({ row, account }) => ({
            accountCode: account.code,
            accountName: account.name,
            partnerName: row.partner_name,
            costCenterCode: centers.get(row.cost_center_id ?? '') ?? '',
            description: row.description,
            documentType: row.document_type,
            documentNo: row.document_no,
            documentDate: row.document_date,
            debit: row.debit,
            credit: row.credit,
          })),
        })),
      }
    },
  }

  const ledger: QueryHandlerRegistration<ReportRangeInput & { accountCode?: string }, GeneralLedgerDto> = {
    query: GetGeneralLedger,
    access: REPORT,
    validate: validator((r) => {
      const accountCode = r.text('accountCode', { pattern: /^\d{1,3}$/, patternMessage: __('sınıf, grup ya da ana hesap kodu') })
      return { ...readRange(r), ...(accountCode ? { accountCode } : {}) }
    }),
    async handle(input, ctx) {
      const range = await resolveRange(deps, ctx, input)
      const accounts = await accountMap(deps)
      const only = input.accountCode ? subtree(accounts, input.accountCode).leaves : undefined
      const groups = groupBy(await readLines(deps, range, accounts, only), (l) => mainCodeOf(l.account.code))
      const centers = await costCenterCodes()
      return {
        ...(await rangeOf(deps, range)),
        sections: [...accounts.values()]
          .filter((a) => a.level === 3 && groups.has(a.code))
          .map((a) => section(a, groups.get(a.code)!, centers))
          .filter((s) => s.lines.length > 0 || /[1-9]/.test(s.opening)),
      }
    },
  }

  const statement: QueryHandlerRegistration<
    ReportRangeInput & { accountCode: string; partnerId?: string; costCenterId?: string },
    AccountStatementDto
  > = {
    query: GetAccountStatement,
    access: REPORT,
    validate: validator((r) => {
      const costCenterId = r.text('costCenterId', { pattern: ID, patternMessage: __('masraf merkezi bulunamadı') })
      return {
        accountCode: readCode(r),
        ...readRange(r),
        ...readPartner(r),
        ...(costCenterId ? { costCenterId } : {}),
      }
    }),
    async handle(input, ctx) {
      const range = await resolveRange(deps, ctx, input)
      const accounts = await accountMap(deps)
      const { root, leaves } = subtree(accounts, input.accountCode)
      const centers = input.costCenterId
        ? withDescendants(input.costCenterId, await deps.t.costCenters.find({}))
        : undefined
      const lines = (await readLines(deps, range, accounts, leaves)).filter(
        ({ row }) =>
          (!input.partnerId || row.partner_id === input.partnerId) &&
          (!centers || (row.cost_center_id !== null && centers.has(row.cost_center_id)))
      )
      return { ...(await rangeOf(deps, range)), ...section(root, lines, await costCenterCodes()) }
    },
  }

  const trial: QueryHandlerRegistration<
    ReportRangeInput & { level?: TrialBalanceLevelDto; excludeClosing?: boolean },
    TrialBalanceDto
  > = {
    query: GetTrialBalance,
    access: REPORT,
    validate: validator((r) => {
      const level = (r.text('level') || undefined) as TrialBalanceLevelDto | undefined
      if (level && !['main', 'sub', 'partner'].includes(level)) r.issues.push({ path: 'level', message: __('geçersiz') })
      return { ...readRange(r), ...(level ? { level } : {}), excludeClosing: r.bool('excludeClosing') ?? false }
    }),
    async handle(input, ctx) {
      const range = await resolveRange(deps, ctx, input)
      const level = input.level ?? 'main'
      const accounts = await accountMap(deps)
      const lines = (await readLines(deps, range, accounts)).filter(
        (l) => !input.excludeClosing || !isYearEnd(l, CLOSING_STEPS)
      )
      const byAccount = groupBy(lines, (l) => l.account.code)
      // Her hesabın satırları kendisine ve üst hesaplarına yazılır; mizan üst hesapta netleşmiş bakiyeyi gösterir.
      const rolled = new Map<string, BookLine[]>()
      for (const [code, own] of byAccount) {
        const parts = code.split('.')
        for (let n = 1; n <= parts.length; n++) {
          const key = parts.slice(0, n).join('.')
          rolled.set(key, [...(rolled.get(key) ?? []), ...own])
        }
      }
      const rows: TrialBalanceRowDto[] = []
      const sum = Object.fromEntries(KEYS.map((k) => [k, ZERO])) as Record<(typeof KEYS)[number], Money>
      for (const a of accounts.values()) {
        const lines = rolled.get(a.code)
        if (!lines || (level === 'main' && a.level > 3)) continue
        const amounts = amountsOf(summarize(lines))
        if (a.level === 3) for (const k of KEYS) sum[k] = sum[k].add(amounts[k])
        rows.push({
          kind: 'account',
          code: a.code,
          name: a.name,
          level: a.level,
          accountCode: a.code,
          partnerId: null,
          ...amountTexts(amounts),
        })
        const own = byAccount.get(a.code) ?? []
        if (level !== 'partner' || !own.some((l) => l.row.partner_id)) continue
        const partners = [...groupBy(own, (l) => l.row.partner_id ?? '')].map(([id, items]) => {
          const last = items.at(-1)!.row
          return { id, code: last.partner_code, name: id ? last.partner_name : __('Cari belirtilmemiş'), items }
        })
        for (const p of partners.sort((x, y) => x.name.localeCompare(y.name, 'tr')))
          rows.push({
            kind: 'partner',
            code: p.code,
            name: p.name,
            level: a.level + 1,
            accountCode: a.code,
            partnerId: p.id || null,
            ...amountTexts(amountsOf(summarize(p.items))),
          })
      }
      return {
        ...(await rangeOf(deps, range)),
        level,
        rows,
        totals: amountTexts(sum),
        isBalanced:
          sum.debit.equals(sum.credit) &&
          sum.totalDebit.equals(sum.totalCredit) &&
          sum.balanceDebit.equals(sum.balanceCredit),
      }
    },
  }

  type Named = { readonly id: string; readonly code: string; readonly name: string }
  const lookups: QueryHandlerRegistration<
    Record<string, never>,
    {
      readonly accounts: ReadonlyArray<{ readonly code: string; readonly name: string }>
      readonly partners: readonly Named[]
      readonly costCenters: readonly Named[]
    }
  > = {
    query: GetReportLookups,
    access: REPORT,
    async handle() {
      const named = ({ id, code, name }: Named) => ({ id, code, name })
      return {
        accounts: [...(await accountMap(deps)).values()].map((a) => ({ code: a.code, name: a.name })),
        partners: await deps.partners.list(),
        costCenters: (await deps.t.costCenters.find({}, { orderBy: [['code', 'asc']] })).map(named),
      }
    },
  }
  return { queries: [balance, journal, ledger, statement, trial, lookups] }
}
