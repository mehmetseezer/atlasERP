/**
 * Yıl sonu kapanışı (iş kuralı 9, kabul 7; ADR-0038): giderlerin yansıtılması, vergi karşılığı, sonucun 590/591'e
 * aktarılması, bilanço hesaplarının kapanışı ve yeni yılın açılışı. Hepsi tek işlemde kesinleşir ve geri alınır.
 */
import { ConflictError, DomainError, Money, NotFoundError, __, sourceText, translated } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CloseFiscalYear,
  FiscalYearClosedV1,
  GetYearEnd,
  PeriodLockedV1,
  PeriodReopenedV1,
  ReopenFiscalYear,
  type YearEndDto,
  type YearEndEntryDto,
} from '../contracts/index.ts'
import { LOCAL_CURRENCY } from '../domain/entry.ts'
import { ZERO, isUnder, local } from '../domain/ledger.ts'
import { periodName } from '../domain/periods.ts'
import { WORK_IN_PROGRESS, costTarget, incomeResult } from '../domain/statements.ts'
import {
  CLOSING_STEPS,
  YEAR_END_STEPS,
  planYearEnd,
  suggestedTax,
  yearEndSource,
  type Posting,
  type YearEndLine,
  type YearEndPlan,
  type YearEndStep,
} from '../domain/year-end.ts'
import { accountIssue } from './accounts.ts'
import { accountMap, activeOpening, isYearEnd, openingMissing, readLines, renumberJournal, type BookLine } from './book.ts'
import { FISCAL_YEAR_RESOURCE, today, validator, type AccountingDeps, type Ctx } from './deps.ts'
import { writeReversal, writeSystemEntry, type NewLine } from './entries.ts'
import type { AccountRow, EntryRow, FiscalYearRow, PeriodRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { INCOME_EXCLUDES, amountsOfLines, centerTypesOf, reversedBalances } from './statements.ts'

const CLOSE = { permission: 'accounting.year.close' } as const
const TITLES: Record<YearEndStep, string> = translated({
  cost: 'Giderlerin yansıtılması ve kapatılması',
  tax: 'Dönem kârı vergi karşılığı',
  result: 'Gelir ve gider hesaplarının kapatılması',
  closing: 'Kapanış fişi',
  opening: 'Açılış fişi',
  transfer: 'Dönem sonucunun geçmiş yıllara devri',
})
const text = (m: Money) => m.toDecimalString()

/** Doğrudan kayıt alan hesap; alt hesapları varsa kırılım istemeyen ilk etkin alt hesap */
function postable(accounts: readonly AccountRow[], root: string, year: FiscalYearRow): AccountRow | undefined {
  return accounts.find(
    (a) =>
      a.level >= 3 &&
      isUnder(a.code, root) &&
      !accountIssue(a, year.cost_set) &&
      !a.requires_partner &&
      !a.requires_cost_center &&
      (!a.currency_code || a.currency_code === LOCAL_CURRENCY)
  )
}

function toPosting(l: BookLine, centerTypes: ReadonlyMap<string, string>): Posting {
  const balance = l.debit.subtract(l.credit)
  const amount = Money.parse(l.row.amount_currency, l.row.currency_code)
  // Bilanço hesabında masraf merkezi yalnızca hesap istiyorsa devreder.
  const centerId = /^[67]/.test(l.account.code) || l.account.requires_cost_center ? l.row.cost_center_id : null
  return {
    accountId: l.account.id,
    code: l.account.code,
    currency: l.row.currency_code,
    partnerId: l.row.partner_id,
    partnerCode: l.row.partner_code,
    partnerName: l.row.partner_name,
    cashboxId: l.row.cashbox_id,
    bankAccountId: l.row.bank_account_id,
    costCenterId: centerId,
    centerType: centerTypes.get(centerId ?? '') ?? '',
    local: balance,
    amount: balance.isNegative() ? amount.negate() : amount,
  }
}

const toNewLine = (l: YearEndLine, description: string): NewLine => ({
  account_id: l.accountId,
  debit: text(l.debit),
  credit: text(l.credit),
  currency_code: l.currency,
  amount_currency: text(l.amountCurrency),
  rate: l.rate,
  partner_id: l.partnerId,
  partner_code: l.partnerCode,
  partner_name: l.partnerName,
  description,
  document_type: '',
  document_no: '',
  document_date: '',
  cashbox_id: l.cashboxId,
  bank_account_id: l.bankAccountId,
  cost_center_id: l.costCenterId,
})

interface Situation {
  readonly year: FiscalYearRow
  readonly next: FiscalYearRow | undefined
  readonly december: PeriodRow
  readonly january: PeriodRow | undefined
  readonly accounts: ReadonlyMap<string, AccountRow>
  readonly lines: readonly BookLine[]
  readonly centerTypes: ReadonlyMap<string, string>
}

async function readSituation(deps: AccountingDeps, id: string): Promise<Situation> {
  const year = await deps.t.years.findOne({ id })
  if (!year) throw new NotFoundError(__('Mali yıl bulunamadı.'))
  const next = await deps.t.years.findOne({ year: year.year + 1 })
  const accounts = await accountMap(deps)
  return {
    year,
    next,
    december: (await deps.t.periods.findOne({ fiscal_year_id: year.id, month: 12 }))!,
    january: next && (await deps.t.periods.findOne({ fiscal_year_id: next.id, month: 1 })),
    accounts,
    lines: await readLines(deps, { year, from: year.start_date, to: year.end_date }, accounts),
    centerTypes: await centerTypesOf(deps),
  }
}

const periodsOf = (deps: AccountingDeps, year: FiscalYearRow) =>
  deps.t.periods.find({ fiscal_year_id: year.id }, { orderBy: [['month', 'asc']] })

async function activeEntries(deps: AccountingDeps, year: FiscalYearRow): Promise<Map<YearEndStep, EntryRow>> {
  const rows = await deps.t.entries.find({ source_module: 'accounting', source_id: year.id, status: 'posted' })
  return new Map(
    YEAR_END_STEPS.flatMap((step) => {
      const row = rows.find((e) => e.source_type === yearEndSource(step) && !e.reversal_of_id)
      return row ? [[step, row] as const] : []
    })
  )
}

/** Kapatmayı engelleyen durumlar */
async function closeProblems(deps: AccountingDeps, ctx: Ctx, s: Situation, plan: YearEndPlan): Promise<string[]> {
  const { year, next } = s
  const problems: string[] = []
  if (today(ctx) <= year.end_date) problems.push(__('{year} mali yılı henüz bitmedi.', { year: year.year }))
  if (await openingMissing(deps, year))
    problems.push(__('{year} mali yılı kapatılmadı ve {year2} açılış fişi yok; önce {year3} yılını kapatın.', { year: year.year - 1, year2: year.year, year3: year.year - 1 }))
  if (!next) problems.push(__('{year} mali yılı açılmamış; açılış fişi için önce yeni yılı açın.', { year: year.year + 1 }))
  else if (await activeOpening(deps, next.id))
    problems.push(__('{year} yılında açılış fişi var; kapanış yeni açılış fişi oluşturacağından önce onu ters kaydedin.', { year: next.year }))
  for (const p of [s.december, s.january])
    if (p?.status === 'locked') problems.push(__('{start_date} dönemi kilitli; fiş yazılabilmesi için yeniden açın.', { start_date: periodName(p.start_date) }))
  let drafts = 0
  for (const p of await periodsOf(deps, year)) drafts += await deps.t.entries.count({ period_id: p.id, status: 'draft' })
  if (drafts) problems.push(__('Yılda {drafts} taslak fiş var; kesinleştirin ya da silin.', { drafts }))
  const failed = (await deps.t.postingLog.find({ status: 'failed' })).filter(
    (e) => year.start_date <= e.document_date && e.document_date <= year.end_date
  ).length
  if (failed) problems.push(__('Yılda {failed} eşlenemeyen olay var; yeniden işleyin ya da kapsam dışı bırakın.', { failed }))
  for (const code of ['697', '698']) {
    const balance = s.lines.reduce((t, l) => (isUnder(l.account.code, code) ? t.add(l.debit).subtract(l.credit) : t), ZERO)
    if (!balance.isZero()) problems.push(__('{code} enflasyon düzeltme hesabı bakiye veriyor; önce elle kapatın.', { code }))
  }
  for (const code of plan.missing) problems.push(__('{code} hesabı kayıt almıyor; etkin, cari ve masraf merkezi istemeyen bir hesap gerekir.', { code }))
  return problems
}

/** Kapatmayı engellemeyen, bakılması gereken durumlar */
function closeWarnings(s: Situation): string[] {
  const warnings: string[] = []
  const has = (code: string) => {
    const slots = new Map<string, Money>()
    for (const l of s.lines)
      if (isUnder(l.account.code, code))
        slots.set(l.account.id, (slots.get(l.account.id) ?? ZERO).add(l.debit).subtract(l.credit))
    return [...slots.values()].some((m) => !m.isZero())
  }
  if (has('191') || has('391'))
    warnings.push(__('Aralık KDV mahsubu yapılmamış; 191 ve 391 bakiyeleri yeni yıla olduğu gibi devreder.'))
  if (has('590') || has('591'))
    warnings.push(__('590 ya da 591 hesabında önceki yılın sonucu duruyor; bu yılın sonucuyla birlikte devreder.'))
  const production = s.lines.reduce(
    (t, l) =>
      l.account.code.startsWith('7') &&
      costTarget(l.account.code, s.centerTypes.get(l.row.cost_center_id ?? '')) === WORK_IN_PROGRESS
        ? t.add(l.debit).subtract(l.credit)
        : t,
    ZERO
  )
  if (!production.isZero())
    warnings.push(__('Yansıtılmamış üretim giderleri 151 hesabına aktarılır; satılan mamule düşen payı kapanıştan önce elle dağıtın.'))
  const reversed = reversedBalances(s.lines)
  if (reversed.length)
    warnings.push(__('Ters bakiye veren hesaplar var ({accountCode}); bilançodan inceleyin.', { accountCode: reversed.map((r) => r.accountCode).join(', ') }))
  return warnings
}

async function newYearEntryCount(deps: AccountingDeps, s: Situation): Promise<number> {
  if (!s.next) return 0
  let count = 0
  for (const p of await periodsOf(deps, s.next))
    count += (await deps.t.entries.find({ period_id: p.id })).filter(
      (e) => !(e.source_module === 'accounting' && e.source_id === s.year.id)
    ).length
  return count
}

function reopenProblems(s: Situation): string[] {
  if (s.next?.status === 'closed') return [__('{year} mali yılı da kapalı; önce onun kapanışını geri alın.', { year: s.next.year })]
  if (s.january?.status === 'locked')
    return [__('{start_date} dönemi kilitli; açılış fişini geri almak için yeniden açın.', { start_date: periodName(s.january.start_date) })]
  return []
}

const stepDate = (s: Situation, step: YearEndStep) =>
  CLOSING_STEPS.includes(step) ? s.year.end_date : `${s.year.year + 1}-01-01`

type LineAmounts = { readonly accountId: string; readonly code: string; readonly debit: Money; readonly credit: Money }
function summary(s: Situation, step: YearEndStep, lines: readonly LineAmounts[], entry?: EntryRow): YearEndEntryDto {
  const byAccount = new Map<string, { debit: Money; credit: Money }>()
  for (const l of lines) {
    const a = byAccount.get(l.code)
    byAccount.set(l.code, { debit: (a?.debit ?? ZERO).add(l.debit), credit: (a?.credit ?? ZERO).add(l.credit) })
  }
  const names = new Map([...s.accounts.values()].map((a) => [a.code, a.name]))
  return {
    step,
    title: TITLES[step],
    date: stepDate(s, step),
    entry: entry ? { id: entry.id, number: entry.number ?? '' } : null,
    total: text(lines.reduce((t, l) => t.add(l.debit), ZERO)),
    lines: [...byAccount].map(([code, a]) => ({
      accountCode: code,
      accountName: names.get(code) ?? '',
      debit: text(a.debit),
      credit: text(a.credit),
    })),
  }
}

interface Preview {
  readonly situation: Situation
  readonly plan: YearEndPlan
  readonly dto: YearEndDto
}
async function previewClose(deps: AccountingDeps, ctx: Ctx, s: Situation, input?: string): Promise<Preview> {
  const planWith = (tax: Money) =>
    planYearEnd({
      postings: s.lines.map((l) => toPosting(l, s.centerTypes)),
      account: (code) => postable([...s.accounts.values()], code, s.year),
      tax,
    })
  const bare = planWith(ZERO)
  // 691'e elle karşılık ayrılmışsa ikinci kez önerilmez.
  const manual = s.lines.reduce((t, l) => (isUnder(l.account.code, '691') ? t.add(l.debit).subtract(l.credit) : t), ZERO)
  const suggested = manual.isZero() ? suggestedTax(bare.profitBeforeTax, (await loadSettings(deps)).taxRate) : ZERO
  const tax = input === undefined ? suggested : local(input)
  const plan = tax.isZero() ? bare : planWith(tax)
  return {
    situation: s,
    plan,
    dto: {
      fiscalYearId: s.year.id,
      year: s.year.year,
      version: s.year.version,
      status: s.year.status,
      entries: plan.entries.map((e) => summary(s, e.step, e.lines)),
      profitBeforeTax: text(plan.profitBeforeTax),
      tax: text(tax),
      totalTax: text(tax.add(manual)),
      suggestedTax: text(suggested),
      netProfit: text(plan.netProfit),
      problems: await closeProblems(deps, ctx, s, plan),
      warnings: closeWarnings(s),
    },
  }
}

async function closedDetail(deps: AccountingDeps, s: Situation): Promise<YearEndDto> {
  const entries: YearEndEntryDto[] = []
  for (const [step, entry] of await activeEntries(deps, s.year)) {
    const rows = await deps.t.lines.find({ entry_id: entry.id }, { orderBy: [['sequence', 'asc']] })
    const lines = rows.map((r) => ({
      accountId: r.account_id,
      code: s.accounts.get(r.account_id)!.code,
      debit: local(r.debit),
      credit: local(r.credit),
    }))
    entries.push(summary(s, step, lines, entry))
  }
  const income = amountsOfLines(
    s.lines.filter((l) => !isYearEnd(l, INCOME_EXCLUDES)),
    s.centerTypes
  )
  const [profit, net] = [incomeResult(income, true), incomeResult(income)]
  const later = await newYearEntryCount(deps, s)
  return {
    fiscalYearId: s.year.id,
    year: s.year.year,
    version: s.year.version,
    status: s.year.status,
    entries,
    profitBeforeTax: text(profit),
    tax: text(profit.subtract(net)),
    totalTax: text(profit.subtract(net)),
    suggestedTax: text(ZERO),
    netProfit: text(net),
    problems: reopenProblems(s),
    warnings: later
      ? [__('{year} yılında {later} fiş var; geri alınca o yılın devir bakiyeleri kapanış yenilenene kadar eksik kalır.', { year: s.year.year + 1, later })]
      : [],
  }
}

async function detail(deps: AccountingDeps, ctx: Ctx, id: string, tax?: string): Promise<YearEndDto> {
  const s = await readSituation(deps, id)
  return s.year.status === 'closed' ? closedDetail(deps, s) : (await previewClose(deps, ctx, s, tax)).dto
}

export function yearEndHandlers(deps: AccountingDeps) {
  const readYearId = (r: InputReader) => r.text('fiscalYearId', { required: true, pattern: ID }) ?? ''
  const readTax = (r: InputReader) => {
    const tax = r.text('tax', {
      pattern: /^\d{1,12}(?:[.,]\d{1,2})?$/,
      patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar'),
    })
    return tax ? { tax: tax.replace(',', '.') } : {}
  }
  const lockYear = async (id: string) => {
    const year = await deps.t.years.lockForUpdate({ id })
    if (!year) throw new NotFoundError(__('Mali yıl bulunamadı.'))
    return year
  }

  const get: QueryHandlerRegistration<{ fiscalYearId: string; tax?: string }, YearEndDto> = {
    query: GetYearEnd,
    access: CLOSE,
    validate: validator((r) => ({ fiscalYearId: readYearId(r), ...readTax(r) })),
    handle: (input, ctx) => detail(deps, ctx, input.fiscalYearId, input.tax),
  }

  const close: CommandHandlerRegistration<
    { fiscalYearId: string; version: number; tax?: string; profitBeforeTax?: string },
    YearEndDto
  > = {
    command: CloseFiscalYear,
    access: CLOSE,
    validate: validator((r) => {
      const profit = r.text('profitBeforeTax', { pattern: /^-?\d{1,15}\.\d{2}$/ })
      return {
        fiscalYearId: readYearId(r),
        version: r.int('version', { required: true, min: 1 }) ?? 0,
        ...readTax(r),
        ...(profit ? { profitBeforeTax: profit } : {}),
      }
    }),
    async handle(input, ctx) {
      const locked = await lockYear(input.fiscalYearId)
      if (locked.status === 'closed') throw new ConflictError(__('{year} mali yılı zaten kapalı.', { year: locked.year }))
      const { situation: s, plan, dto } = await previewClose(deps, ctx, await readSituation(deps, locked.id), input.tax)
      if (dto.problems.length) throw new DomainError(dto.problems.join(' '))
      if (input.profitBeforeTax !== undefined && input.profitBeforeTax !== dto.profitBeforeTax)
        throw new ConflictError(__('Siz incelerken deftere yeni kayıt girildi ve kâr değişti; önizlemeyi ve vergi karşılığını yeniden kontrol edin.'))
      for (const { step, lines } of plan.entries) {
        const isClosing = CLOSING_STEPS.includes(step)
        const description = `${isClosing ? s.year.year : s.next!.year} ${TITLES[step].toLocaleLowerCase('tr')}`
        await writeSystemEntry(
          deps,
          ctx,
          {
            date: stepDate(s, step),
            type: isClosing ? 'closing' : step === 'opening' ? 'opening' : 'general',
            description,
            source_type: yearEndSource(step),
            source_id: s.year.id,
            source_no: sourceText('{year} yıl sonu kapanışı', { year: s.year.year }),
          },
          isClosing ? s.december : s.january!,
          lines.map((l) => toNewLine(l, description))
        )
      }
      const now = ctx.now().toISOString()
      for (const p of await periodsOf(deps, s.year)) {
        if (p.status === 'locked') continue
        await deps.t.periods.updateVersioned({ id: p.id }, p.version, { status: 'locked', locked_modules: '', updated_at: now })
        ctx.publish(PeriodLockedV1, { periodId: p.id, startDate: p.start_date, endDate: p.end_date, status: 'locked', modules: [] })
      }
      await deps.t.years.updateVersioned({ id: s.year.id }, input.version, { status: 'closed', updated_at: now })
      await renumberJournal(deps, s.december)
      ctx.publish(FiscalYearClosedV1, {
        fiscalYearId: s.year.id,
        year: s.year.year,
        endDate: s.year.end_date,
        netProfit: dto.netProfit,
      })
      ctx.audit.resource(FISCAL_YEAR_RESOURCE, s.year.id, {
        status: { before: s.year.status, after: 'closed' },
        netProfit: { after: dto.netProfit },
        tax: { after: dto.totalTax },
      })
      await ctx.activity.note(FISCAL_YEAR_RESOURCE, s.year.id, sourceText('{year} mali yılı kapatıldı.', { year: s.year.year }))
      return detail(deps, ctx, s.year.id)
    },
  }

  const reopen: CommandHandlerRegistration<{ fiscalYearId: string; reason: string }, YearEndDto> = {
    command: ReopenFiscalYear,
    access: CLOSE,
    validate: validator((r) => ({
      fiscalYearId: readYearId(r),
      reason: r.text('reason', { required: true, max: 500 }) ?? '',
    })),
    async handle({ fiscalYearId, reason }, ctx) {
      const year = await lockYear(fiscalYearId)
      if (year.status !== 'closed') throw new ConflictError(__('{year} mali yılı kapalı değil.', { year: year.year }))
      const s = await readSituation(deps, year.id)
      const [problem] = reopenProblems(s)
      if (problem) throw new DomainError(problem)
      for (const [step, entry] of [...(await activeEntries(deps, year))].reverse())
        await writeReversal(deps, ctx, entry, {
          version: entry.version,
          date: entry.date,
          period: CLOSING_STEPS.includes(step) ? s.december : s.january!,
          reason,
        })
      const now = ctx.now().toISOString()
      await deps.t.periods.updateVersioned({ id: s.december.id }, s.december.version, { status: 'open', updated_at: now })
      await deps.t.years.updateVersioned({ id: year.id }, year.version, { status: 'open', updated_at: now })
      await renumberJournal(deps, s.december)
      ctx.publish(PeriodReopenedV1, {
        periodId: s.december.id,
        startDate: s.december.start_date,
        endDate: s.december.end_date,
        reason,
      })
      ctx.audit.resource(FISCAL_YEAR_RESOURCE, year.id, {
        status: { before: 'closed', after: 'open' },
        reason: { after: reason },
      })
      await ctx.activity.note(FISCAL_YEAR_RESOURCE, year.id, sourceText('{year} mali yılının kapanışı geri alındı. Gerekçe: {reason}', { year: year.year, reason }))
      return detail(deps, ctx, year.id)
    },
  }
  return { queries: [get], commands: [close, reopen] }
}
