/**
 * Dönem sonu KDV mahsubu (iş kuralı 8, kabul 6): 191 ve 391'in dönem sonu bakiyesini kapatan fiş. Bakiye yıl
 * başından kümülatiftir; bu yüzden mahsuplar sırayla yapılır ve sondan başa doğru iptal edilir.
 */
import { DomainError, NotFoundError } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CancelVatOffset,
  CreateVatOffset,
  GetVatOffset,
  ListVatOffsets,
  type VatOffsetDto,
  type VatOffsetPeriodDto,
} from '../contracts/index.ts'
import { LOCAL_CURRENCY } from '../domain/entry.ts'
import { ZERO, isUnder, local, summarize } from '../domain/ledger.ts'
import { periodName } from '../domain/periods.ts'
import { INPUT_VAT, OUTPUT_VAT, vatOffsetLines, type VatBalance } from '../domain/vat-offset.ts'
import { accountIssue } from './accounts.ts'
import { accountMap, readLines, type BookLine } from './book.ts'
import { ENTRY_RESOURCE, ENTRY_SEQUENCE, today, validator, type AccountingDeps, type Ctx } from './deps.ts'
import { publishPosted, requirePeriod, sums, writeLines, writeReversal, type NewLine } from './entries.ts'
import type { AccountRow, EntryRow, FiscalYearRow, PeriodRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const MANAGE = { permission: 'accounting.vat.manage' } as const
export const VAT_OFFSET_SOURCE = { source_module: 'accounting', source_type: 'vat_offset' } as const

const activeEntry = async (deps: AccountingDeps, periodId: string) =>
  (await deps.t.entries.find({ ...VAT_OFFSET_SOURCE, source_id: periodId, status: 'posted' })).find(
    (e) => !e.reversal_of_id
  )

interface Book {
  readonly year: FiscalYearRow
  readonly periods: readonly PeriodRow[]
  readonly accounts: ReadonlyMap<string, AccountRow>
  readonly payable: AccountRow | undefined
  readonly carried: AccountRow | undefined
  readonly targetCodes: readonly [string, string]
  readonly lines: readonly BookLine[]
}

async function readBook(deps: AccountingDeps, year: FiscalYearRow): Promise<Book> {
  const accounts = await accountMap(deps)
  const all = [...accounts.values()]
  const s = await loadSettings(deps)
  const byCode = (code: string) => all.find((a) => a.code === code)
  const carried = byCode(s.vatCarriedAccountCode)
  const only = all.filter(
    (a) => a.level >= 3 && (isUnder(a.code, INPUT_VAT) || isUnder(a.code, OUTPUT_VAT) || a.id === carried?.id)
  )
  return {
    year,
    periods: await deps.t.periods.find({ fiscal_year_id: year.id }, { orderBy: [['month', 'asc']] }),
    accounts,
    payable: byCode(s.vatPayableAccountCode),
    carried,
    targetCodes: [s.vatPayableAccountCode, s.vatCarriedAccountCode],
    lines: await readLines(deps, { year, from: year.start_date, to: year.end_date }, accounts, only),
  }
}

/** Hesapların dönem sonundaki bakiyesi */
function balancesAt(book: Book, period: PeriodRow): { vat: VatBalance[]; carried: VatBalance } {
  const groups = new Map<string, BookLine[]>()
  for (const l of book.lines)
    if (l.entry.date <= period.end_date) groups.set(l.account.id, [...(groups.get(l.account.id) ?? []), l])
  const of = (accountId: string): VatBalance => ({
    accountId,
    balance: summarize(groups.get(accountId) ?? []).balance,
  })
  return {
    vat: [...groups.keys()].filter((id) => id !== book.carried?.id).map(of),
    carried: book.carried ? of(book.carried.id) : { accountId: '', balance: ZERO },
  }
}

async function statusOf(deps: AccountingDeps, book: Book, period: PeriodRow): Promise<VatOffsetPeriodDto> {
  const entry = await activeEntry(deps, period.id)
  const open = balancesAt(book, period).vat.some((v) => !v.balance.isZero())
  return {
    periodId: period.id,
    periodName: periodName(period.start_date),
    endDate: period.end_date,
    status: entry ? 'done' : open ? 'pending' : 'empty',
    isStale: Boolean(entry) && open,
    entry: entry ? { id: entry.id, number: entry.number ?? '' } : null,
  }
}

function targetProblem(book: Book): string {
  const [payableCode, carriedCode] = book.targetCodes
  for (const [account, code] of [
    [book.payable, payableCode],
    [book.carried, carriedCode],
  ] as const) {
    const issue =
      accountIssue(account, book.year.cost_set) ??
      (account!.requires_partner
        ? 'hesap cari ister'
        : account!.requires_cost_center
          ? 'hesap masraf merkezi ister'
          : account!.currency_code && account!.currency_code !== LOCAL_CURRENCY
            ? 'dövizli hesap kullanılamaz'
            : undefined)
    if (issue) return `${code}: ${issue}. Muhasebe parametrelerinden uygun hesabı seçin.`
  }
  return ''
}

async function offsetDetail(deps: AccountingDeps, ctx: Ctx, period: PeriodRow): Promise<VatOffsetDto> {
  const year = (await deps.t.years.findOne({ id: period.fiscal_year_id }))!
  const book = await readBook(deps, year)
  const status = await statusOf(deps, book, period)
  const name = status.periodName
  let problem = ''
  for (const p of book.periods)
    if (p.start_date > period.start_date && (await activeEntry(deps, p.id))) {
      problem = `${periodName(p.start_date)} mahsubu yapılmış; önce onu iptal edin.`
      break
    }
  if (!problem && status.status !== 'done')
    problem = today(ctx) < period.end_date ? `${name} henüz bitmedi; mahsup dönem sonunda yapılır.` : targetProblem(book)

  const lines = status.entry
    ? (await deps.t.lines.find({ entry_id: status.entry.id }, { orderBy: [['sequence', 'asc']] })).map((l) => ({
        accountId: l.account_id,
        debit: local(l.debit),
        credit: local(l.credit),
      }))
    : ((b) => vatOffsetLines(b.vat, b.carried, book.payable?.id ?? ''))(balancesAt(book, period))
  // Hesabı bulunamayan fark satırı da önizlemede görünür.
  const codeOf = (id: string) => book.accounts.get(id)?.code ?? book.targetCodes[0]
  const net = (test: (code: string) => boolean) =>
    lines.filter((l) => test(codeOf(l.accountId))).reduce((sum, l) => sum.add(l.debit).subtract(l.credit), ZERO)
  const input = net((c) => isUnder(c, INPUT_VAT)).negate()
  const output = net((c) => isUnder(c, OUTPUT_VAT))
  const carried = net((c) => isUnder(c, '190'))
  const payable = net((c) => isUnder(c, '360')).negate()

  const earlierPending: string[] = []
  for (const p of book.periods)
    if (p.start_date < period.start_date) {
      const s = await statusOf(deps, book, p)
      if (s.status === 'pending' || s.isStale) earlierPending.push(s.periodName)
    }
  const failed = await deps.t.postingLog.find({ status: 'failed' })
  return {
    ...status,
    lines: lines.map((l) => ({
      accountCode: codeOf(l.accountId),
      accountName: book.accounts.get(l.accountId)?.name ?? '',
      debit: l.debit.toDecimalString(),
      credit: l.credit.toDecimalString(),
    })),
    outputVat: output.toDecimalString(),
    inputVat: input.toDecimalString(),
    carriedUsed: (carried.isNegative() ? carried.negate() : ZERO).toDecimalString(),
    carriedForward: (carried.isNegative() ? ZERO : carried).toDecimalString(),
    payable: payable.toDecimalString(),
    problem,
    earlierPending: status.entry ? [] : earlierPending,
    draftCount: await deps.t.entries.count({ period_id: period.id, status: 'draft' }),
    failedEventCount: failed.filter((e) => e.document_date <= period.end_date).length,
  }
}

export function vatOffsetHandlers(deps: AccountingDeps) {
  const found = (p: PeriodRow | undefined) => {
    if (!p) throw new NotFoundError('Dönem bulunamadı.')
    return p
  }
  const periodIdOf = (r: InputReader) => r.text('periodId', { required: true, pattern: ID }) ?? ''
  const readPeriodId = validator((r) => ({ periodId: periodIdOf(r) }))

  const list: QueryHandlerRegistration<{ year?: number }, VatOffsetPeriodDto[]> = {
    query: ListVatOffsets,
    access: MANAGE,
    validate: validator((r) => {
      const year = r.int('year', { min: 2000, max: 2100 })
      return year === undefined ? {} : { year }
    }),
    async handle(input) {
      const years = await deps.t.years.find({}, { orderBy: [['year', 'desc']] })
      const year = input.year ? years.find((y) => y.year === input.year) : years[0]
      if (!year) return []
      const book = await readBook(deps, year)
      return Promise.all(book.periods.map((p) => statusOf(deps, book, p)))
    },
  }
  const get: QueryHandlerRegistration<{ periodId: string }, VatOffsetDto> = {
    query: GetVatOffset,
    access: MANAGE,
    validate: readPeriodId,
    handle: async ({ periodId }, ctx) => offsetDetail(deps, ctx, found(await deps.t.periods.findOne({ id: periodId }))),
  }
  const create: CommandHandlerRegistration<{ periodId: string }, VatOffsetDto> = {
    command: CreateVatOffset,
    access: MANAGE,
    validate: readPeriodId,
    async handle({ periodId }, ctx) {
      const period = found(await deps.t.periods.lockForUpdate({ id: periodId }))
      await requirePeriod(deps, ctx, period.end_date)
      const preview = await offsetDetail(deps, ctx, period)
      const { periodName: name } = preview
      if (preview.entry)
        throw new DomainError(`${name} mahsubu ${preview.entry.number} fişiyle yapılmış; yenilemek için önce iptal edin.`)
      if (preview.problem) throw new DomainError(preview.problem)
      if (!preview.lines.length) throw new DomainError(`${name} sonunda 191 ve 391 hesaplarında mahsup edilecek bakiye yok.`)
      const ids = new Map([...(await accountMap(deps)).values()].map((a) => [a.code, a.id]))
      const title = `${name} KDV mahsubu`
      const lines = preview.lines.map(
        (l): NewLine => ({
          account_id: ids.get(l.accountCode)!,
          debit: l.debit,
          credit: l.credit,
          currency_code: LOCAL_CURRENCY,
          amount_currency: local(l.debit).isZero() ? l.credit : l.debit,
          rate: '1',
          partner_id: null,
          partner_code: '',
          partner_name: '',
          description: title,
          document_type: '',
          document_no: '',
          document_date: '',
          cashbox_id: null,
          bank_account_id: null,
          cost_center_id: null,
        })
      )
      const now = ctx.now().toISOString()
      const entry: EntryRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ENTRY_SEQUENCE.code, { date: period.end_date }),
        journal_no: null,
        date: period.end_date,
        period_id: period.id,
        type: 'general',
        description: title,
        status: 'posted',
        ...VAT_OFFSET_SOURCE,
        source_event: '',
        source_id: period.id,
        source_no: 'KDV mahsubu',
        ...sums(lines),
        reversal_of_id: null,
        reversal_reason: '',
        posted_at: now,
        posted_by: ctx.principal?.userId ?? null,
        approval_request_id: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.entries.insert(entry)
      await writeLines(deps, ctx, { id: entry.id, period_id: period.id, posted: true }, lines)
      publishPosted(ctx, entry)
      ctx.audit.resource(ENTRY_RESOURCE, entry.id, { number: { after: entry.number }, source: { after: title } })
      return offsetDetail(deps, ctx, period)
    },
  }
  const cancel: CommandHandlerRegistration<{ periodId: string; reason: string }, VatOffsetDto> = {
    command: CancelVatOffset,
    access: MANAGE,
    validate: validator((r) => ({
      periodId: periodIdOf(r),
      reason: r.text('reason', { required: true, max: 500 }) ?? '',
    })),
    async handle({ periodId, reason }, ctx) {
      const period = found(await deps.t.periods.lockForUpdate({ id: periodId }))
      const entry = await activeEntry(deps, period.id)
      const name = periodName(period.start_date)
      if (!entry) throw new DomainError(`${name} için KDV mahsubu yapılmamış.`)
      const { problem } = await offsetDetail(deps, ctx, period)
      if (problem) throw new DomainError(problem)
      await requirePeriod(deps, ctx, entry.date)
      await writeReversal(deps, ctx, entry, { version: entry.version, date: entry.date, period, reason })
      return offsetDetail(deps, ctx, period)
    },
  }
  return { queries: [list, get], commands: [create, cancel] }
}
