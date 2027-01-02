/**
 * KDV beyanname hazırlığı. Taslak her açılışta finans belgelerinden hesaplanır; kesinleşince tablo dondurulur.
 * Beyanname buradan gönderilmez: tablo, İnternet Vergi Dairesi'ndeki beyannamenin karşılaştırma ve giriş kaynağıdır.
 */
import { ConflictError, DomainError, Money, NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  FinalizeVatReturn,
  GetVatReturn,
  ListVatReturns,
  ReopenVatReturn,
  SaveVatReturn,
  type VatAdjustmentDto,
  type VatReturnDto,
  type VatReturnPeriodDto,
} from '../contracts/index.ts'
import { LOCAL_CURRENCY } from '../domain/entry.ts'
import { ZERO, isUnder, local } from '../domain/ledger.ts'
import { periodName } from '../domain/periods.ts'
import { INPUT_VAT, OUTPUT_VAT } from '../domain/vat-offset.ts'
import { ADJUSTABLE, vatReturn } from '../domain/vat-return.ts'
import { CLOSING_STEPS } from '../domain/year-end.ts'
import { accountMap, isYearEnd, readLines } from './book.ts'
import { VAT_RETURN_RESOURCE, readId, today, validator, type AccountingDeps, type Ctx } from './deps.ts'
import type { PeriodRow, VatReturnRecord } from './rows.ts'
import { loadSettings } from './settings.ts'
import { VAT_OFFSET_SOURCE } from './vat-offsets.ts'

const MANAGE = { permission: 'accounting.vat.manage' } as const
const MAX_ADJUSTMENTS = 50

type Content = Omit<VatReturnDto, keyof VatReturnPeriodDto | 'problem' | 'version'> & { payable: string; carriedOut: string }
type Ref = { periodId: string; version: number }

const contentOf = (r: VatReturnRecord | undefined) => (r?.status === 'final' ? (JSON.parse(r.content) as Content) : undefined)

/** 391 ve 191'in dönem hareketi ile 190'ın dönem başındaki bakiyesi. Mahsup ve kapanış fişleri sayılmaz. */
async function ledgerOf(deps: AccountingDeps, period: PeriodRow) {
  const year = (await deps.t.years.findOne({ id: period.fiscal_year_id }))!
  const carried = (await loadSettings(deps)).vatCarriedAccountCode
  const accounts = await accountMap(deps)
  const only = [...accounts.values()].filter(
    (a) => a.level >= 3 && [INPUT_VAT, OUTPUT_VAT, carried].some((root) => isUnder(a.code, root))
  )
  const lines = (await readLines(deps, { year, from: period.start_date, to: period.end_date }, accounts, only)).filter(
    (l) => !isYearEnd(l, CLOSING_STEPS)
  )
  const net = (root: string, before: boolean) =>
    lines
      .filter((l) => isUnder(l.account.code, root) && l.before === before && (before || l.entry.source_type !== VAT_OFFSET_SOURCE.source_type))
      .reduce((s, l) => s.add(l.debit).subtract(l.credit), ZERO)
  return { output: net(OUTPUT_VAT, false).negate(), input: net(INPUT_VAT, false), carried: net(carried, true) }
}

async function carriedInOf(deps: AccountingDeps, record: VatReturnRecord | undefined, period: PeriodRow, ledger: Money) {
  if (record?.carried_in) return { value: local(record.carried_in), source: 'manual' as const }
  const previous = (await deps.t.periods.find({}, { orderBy: [['start_date', 'desc']] })).find((p) => p.start_date < period.start_date)
  const content = previous && contentOf(await deps.t.vatReturns.findOne({ period_id: previous.id }))
  if (content) return { value: local(content.carriedOut), source: 'previous' as const }
  return { value: ledger.isNegative() ? ZERO : ledger, source: 'ledger' as const }
}

async function compute(deps: AccountingDeps, period: PeriodRow, record: VatReturnRecord | undefined): Promise<Content> {
  const adjustments = JSON.parse(record?.adjustments ?? '[]') as VatAdjustmentDto[]
  const documents = await deps.vatDocuments.list(period.start_date, period.end_date)
  const ledger = await ledgerOf(deps, period)
  const carried = await carriedInOf(deps, record, period, ledger.carried)
  const { rows, totals } = vatReturn(documents, adjustments, carried.value)
  const { expectedOutputAccount, expectedInputAccount, ...rest } = totals
  const check = (accountCode: string, expected: string, actual: Money) => ({
    accountCode,
    expected,
    ledger: actual.toDecimalString(),
    difference: actual.subtract(local(expected)).toDecimalString(),
  })
  return {
    ...rest,
    rows,
    adjustments,
    carriedInSource: carried.source,
    checks: [check(OUTPUT_VAT, expectedOutputAccount, ledger.output), check(INPUT_VAT, expectedInputAccount, ledger.input)],
  }
}

const head = (p: PeriodRow, r: VatReturnRecord | undefined): VatReturnPeriodDto => {
  const content = contentOf(r)
  return {
    periodId: p.id,
    periodName: periodName(p.start_date),
    endDate: p.end_date,
    status: r?.status ?? 'none',
    payable: content?.payable ?? '',
    carriedOut: content?.carriedOut ?? '',
  }
}

export async function vatReturnOf(deps: AccountingDeps, ctx: Ctx, period: PeriodRow): Promise<VatReturnDto> {
  const record = await deps.t.vatReturns.findOne({ period_id: period.id })
  const content = contentOf(record) ?? (await compute(deps, period, record))
  let problem = ''
  if (record?.status === 'final') {
    const periods = new Map((await deps.t.periods.find({})).map((p) => [p.id, p]))
    const later = (await deps.t.vatReturns.find({ status: 'final' }))
      .map((r) => periods.get(r.period_id)!)
      .filter((p) => p.start_date > period.start_date)
      .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))[0]
    if (later) problem = __('{start_date} hazırlığı kesinleşmiş; önce onu yeniden açın.', { start_date: periodName(later.start_date) })
  } else if (today(ctx) <= period.end_date) problem = __('{start_date} henüz bitmedi; hazırlık dönem sonunda kesinleşir.', { start_date: periodName(period.start_date) })
  return { ...head(period, record), ...content, problem, version: record?.version ?? 0 }
}

export function vatReturnHandlers(deps: AccountingDeps) {
  const periodOf = async (id: string) => {
    const p = await deps.t.periods.lockForUpdate({ id })
    if (!p) throw new NotFoundError(__('Dönem bulunamadı.'))
    return p
  }
  const readRef = (r: InputReader): Ref => ({
    periodId: r.text('periodId', { required: true, pattern: ID }) ?? '',
    version: r.int('version', { required: true, min: 0 }) ?? 0,
  })
  /** Kayıt yoksa taslak açılır; varsa sürümü denetlenip yazılır. */
  async function write(ctx: Ctx, period: PeriodRow, version: number, patch: Partial<VatReturnRecord>): Promise<void> {
    const now = ctx.now().toISOString()
    const record = await deps.t.vatReturns.findOne({ period_id: period.id })
    if (record) await deps.t.vatReturns.updateVersioned({ id: record.id }, version, { ...patch, updated_at: now })
    else
      await deps.t.vatReturns.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        period_id: period.id,
        status: 'draft',
        carried_in: '',
        adjustments: '[]',
        content: '',
        finalized_at: '',
        finalized_by: null,
        version: 1,
        created_at: now,
        updated_at: now,
        ...patch,
      })
    ctx.audit.resource(VAT_RETURN_RESOURCE, period.id, { status: { after: patch.status ?? 'draft' } })
  }
  const assertDraft = async (period: PeriodRow) => {
    if ((await deps.t.vatReturns.findOne({ period_id: period.id }))?.status === 'final')
      throw new ConflictError(__('Kesinleşmiş hazırlık değiştirilemez; önce yeniden açın.'))
  }

  const list: QueryHandlerRegistration<{ year?: number }, VatReturnPeriodDto[]> = {
    query: ListVatReturns,
    access: MANAGE,
    validate: validator((r) => {
      const year = r.int('year', { min: 2000, max: 2100 })
      return year === undefined ? {} : { year }
    }),
    async handle(input) {
      const years = await deps.t.years.find({}, { orderBy: [['year', 'desc']] })
      const year = input.year ? years.find((y) => y.year === input.year) : years[0]
      if (!year) return []
      const records = new Map((await deps.t.vatReturns.find({})).map((r) => [r.period_id, r]))
      const periods = await deps.t.periods.find({ fiscal_year_id: year.id }, { orderBy: [['month', 'asc']] })
      return periods.map((p) => head(p, records.get(p.id)))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, VatReturnDto> = {
    query: GetVatReturn,
    access: MANAGE,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const period = await deps.t.periods.findOne({ id })
      if (!period) throw new NotFoundError(__('Dönem bulunamadı.'))
      return vatReturnOf(deps, ctx, period)
    },
  }

  const readMoney = (r: InputReader, path: string, required: boolean) => {
    const text = r.text(path, {
      required,
      pattern: /^\d{1,12}(?:[.,]\d{1,2})?$/,
      patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar'),
    })
    return text && !r.issues.some((i) => i.path === path) ? Money.parse(text.replace(',', '.'), LOCAL_CURRENCY).toDecimalString() : ''
  }
  const save: CommandHandlerRegistration<Ref & { carriedIn?: string; adjustments: readonly VatAdjustmentDto[] }, VatReturnDto> = {
    command: SaveVatReturn,
    access: MANAGE,
    validate: validator((r, input) => {
      const ref = readRef(r)
      const carriedIn = readMoney(r, 'carriedIn', false)
      const raw = (input as { adjustments?: unknown } | null)?.adjustments
      const items = Array.isArray(raw) ? raw : []
      if (items.length > MAX_ADJUSTMENTS) r.issues.push({ path: 'adjustments', message: __('en çok {MAX_ADJUSTMENTS} satır olabilir', { MAX_ADJUSTMENTS }) })
      const adjustments = items.slice(0, MAX_ADJUSTMENTS).map((item, i): VatAdjustmentDto => {
        const child = new InputReader(item)
        const section = child.text('section', { required: true }) as VatAdjustmentDto['section']
        if (section && !ADJUSTABLE.includes(section)) child.issues.push({ path: 'section', message: __('other veya deduction') })
        const row = {
          section,
          description: child.text('description', { required: true, max: 200 }) ?? '',
          base: readMoney(child, 'base', false) || ZERO.toDecimalString(),
          vat: readMoney(child, 'vat', true),
        }
        r.absorb(`adjustments.${i}`, child)
        return row
      })
      return { ...ref, adjustments, ...(carriedIn ? { carriedIn } : {}) }
    }),
    async handle(input, ctx) {
      const period = await periodOf(input.periodId)
      await assertDraft(period)
      await write(ctx, period, input.version, { carried_in: input.carriedIn ?? '', adjustments: JSON.stringify(input.adjustments) })
      return vatReturnOf(deps, ctx, period)
    },
  }
  const finalize: CommandHandlerRegistration<Ref, VatReturnDto> = {
    command: FinalizeVatReturn,
    access: MANAGE,
    validate: validator(readRef),
    async handle(input, ctx) {
      const period = await periodOf(input.periodId)
      await assertDraft(period)
      const { problem } = await vatReturnOf(deps, ctx, period)
      if (problem) throw new DomainError(problem)
      const content = await compute(deps, period, await deps.t.vatReturns.findOne({ period_id: period.id }))
      await write(ctx, period, input.version, {
        status: 'final',
        content: JSON.stringify(content),
        finalized_at: ctx.now().toISOString(),
        finalized_by: ctx.principal?.userId ?? null,
      })
      return vatReturnOf(deps, ctx, period)
    },
  }
  const reopen: CommandHandlerRegistration<Ref, VatReturnDto> = {
    command: ReopenVatReturn,
    access: MANAGE,
    validate: validator(readRef),
    async handle(input, ctx) {
      const period = await periodOf(input.periodId)
      const current = await vatReturnOf(deps, ctx, period)
      if (current.status !== 'final') throw new ConflictError(__('Yalnızca kesinleşmiş hazırlık yeniden açılır.'))
      if (current.problem) throw new DomainError(current.problem)
      await write(ctx, period, input.version, { status: 'draft', content: '', finalized_at: '', finalized_by: null })
      return vatReturnOf(deps, ctx, period)
    },
  }
  return { queries: [list, get], commands: [save, finalize, reopen] }
}
