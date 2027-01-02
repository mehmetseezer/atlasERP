/**
 * Vergi takvimi (ADR-0082). Dönemler ve günler ayarlardaki mükellefiyetten hesaplanır; yalnızca verildi kaydı saklanır.
 * Önerilen tutar kayıtlara göredir, beyannamenin kendisi değildir.
 */
import { AuthorizationError, ConflictError, DomainError, NotFoundError, __, sourceText } from '@atlas/kernel'
import type { CommandHandlerRegistration, InputReader, QueryHandlerRegistration } from '@atlas/sdk'
import {
  FileTaxReturn,
  GetTaxCalendar,
  GetTaxFiling,
  ReopenTaxReturn,
  SaveTaxFiling,
  type AccountingSettingsDto,
  type TaxCalendarDto,
  type TaxFilingDetailDto,
  type TaxFilingDto,
  type TaxPartDto,
} from '../contracts/index.ts'
import { ZERO, isUnder, local } from '../domain/ledger.ts'
import { periodName } from '../domain/periods.ts'
import { DEFAULT_RATE, provisionalTax } from '../domain/provisional-tax.ts'
import { incomeResult } from '../domain/statements.ts'
import { dueOn, parseTaxFilingId, taxFilingId, taxSlots, taxState, type TaxSlot } from '../domain/tax-calendar.ts'
import { TAXES_PAYABLE } from '../domain/vat-offset.ts'
import { accountMap, isYearEnd, readLines } from './book.ts'
import { DATE, TAX_FILING_RESOURCE, failOn, today, validator, type AccountingDeps, type Ctx, type Ref } from './deps.ts'
import type { FiscalYearRow, PeriodRow, TaxFilingRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { INCOME_EXCLUDES, amountsOfLines, centerTypesOf } from './statements.ts'
import { VAT_OFFSET_SOURCE } from './vat-offsets.ts'
import { vatReturnOf } from './vat-returns.ts'

const MANAGE = { permission: 'accounting.vat.manage' } as const
const SOCIAL_SECURITY = '361'
const DAYS = 45
const INPUTS = ['additions', 'deductions', 'losses', 'credits'] as const
const DAY_MS = 86_400_000
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
const amountOr = (text: string) => (text ? local(text) : ZERO)

/** Finans raporlarını görme izni olmayan kullanıcıda KDV tutarı hesaplanamaz. */
async function vatOf(deps: AccountingDeps, ctx: Ctx, period: PeriodRow) {
  try {
    return await vatReturnOf(deps, ctx, period)
  } catch (error) {
    if (error instanceof AuthorizationError) return undefined
    throw error
  }
}

interface Calendar {
  readonly settings: AccountingSettingsDto
  readonly slots: readonly TaxSlot[]
  readonly filings: ReadonlyMap<string, TaxFilingRow>
  readonly work: ReadonlyMap<string, number>
}
async function calendar(deps: AccountingDeps, years: readonly number[]): Promise<Calendar> {
  const settings = await loadSettings(deps)
  const opened = new Set((await deps.t.years.find({})).map((y) => y.year))
  const slots = settings.taxTrackingStart
    ? years
        .filter((y) => opened.has(y))
        .flatMap((y) => taxSlots({ taxpayer: settings.taxpayerType, withholding: settings.withholdingFrequency, eLedger: settings.eLedger }, y))
        .filter((s) => s.to >= `${settings.taxTrackingStart}-01`)
    : []
  const dues = slots.map((s) => s.due).sort()
  return {
    settings,
    slots,
    filings: new Map((await deps.t.taxFilings.find({})).map((r) => [taxFilingId(r), r])),
    work: dues.length ? await deps.close.workdays(dues[0]!, addDays(dues.at(-1)!, 14)) : new Map(),
  }
}

async function toDto(deps: AccountingDeps, ctx: Ctx, c: Calendar, s: TaxSlot): Promise<TaxFilingDto> {
  const id = taxFilingId(s)
  const r = c.filings.get(id)
  const dueDate = r?.due_date || dueOn(s.due, c.work)
  const now = today(ctx)
  let empty = false
  if (s.kind === 'vat2' && !r?.filed_on && s.to < now) {
    // Sorumlu sıfatıyla KDV doğmayan ayda 2 No.lu beyanname verilmez.
    const period = await deps.t.periods.findOne({ start_date: s.from })
    const vat = period && (await vatOf(deps, ctx, period))
    empty = !!vat && !Number(vat.reverseCharge)
  }
  return {
    id,
    kind: s.kind,
    period: s.period,
    from: s.from,
    to: s.to,
    dueDate,
    extended: !!r?.due_date,
    state: taxState({ filedOn: r?.filed_on ?? '', to: s.to, due: dueDate, empty }, now),
    filedOn: r?.filed_on ?? '',
    reference: r?.reference ?? '',
    amount: r?.amount ?? '',
    note: r?.note ?? '',
    version: r?.version ?? 0,
  }
}

/** Verilmemiş beyannameler: dönemi bitmiş ve son günü `until` gününe kadar olanlar */
export async function pendingFilings(deps: AccountingDeps, ctx: Ctx, until: string): Promise<TaxFilingDto[]> {
  const years = (await deps.t.years.find({}, { orderBy: [['year', 'asc']] })).map((y) => y.year)
  const c = await calendar(deps, years)
  const now = today(ctx)
  const near = c.slots.filter((s) => s.to < now && !c.filings.get(taxFilingId(s))?.filed_on && s.due <= until)
  const rows: TaxFilingDto[] = []
  for (const s of near) rows.push(await toDto(deps, ctx, c, s))
  return rows.filter((r) => r.state === 'late' || r.state === 'due').sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))
}

const part = (key: TaxPartDto['key'], amount: { toDecimalString(): string } | string): TaxPartDto => ({ key, amount: typeof amount === 'string' ? amount : amount.toDecimalString() })

async function profitUntil(deps: AccountingDeps, year: FiscalYearRow, to: string) {
  const lines = (await readLines(deps, { year, from: year.start_date, to }, await accountMap(deps))).filter((l) => !isYearEnd(l, INCOME_EXCLUDES))
  return incomeResult(amountsOfLines(lines, await centerTypesOf(deps)), true)
}

/** Dönemde 360 ve 361'e yazılan borçlar; KDV mahsubu ve sorumlu sıfatıyla KDV hariç */
async function withheld(deps: AccountingDeps, ctx: Ctx, year: FiscalYearRow, s: TaxSlot): Promise<TaxFilingDetailDto['suggestion']> {
  const accounts = await accountMap(deps)
  const only = [...accounts.values()].filter((a) => isUnder(a.code, TAXES_PAYABLE) || isUnder(a.code, SOCIAL_SECURITY))
  let [taxes, premiums] = [ZERO, ZERO]
  for (const l of await readLines(deps, { year, from: s.from, to: s.to }, accounts, only)) {
    if (l.before || l.entry.status !== 'posted' || l.entry.reversal_of_id || l.entry.type === 'opening') continue
    if (l.entry.source_module === VAT_OFFSET_SOURCE.source_module && l.entry.source_type === VAT_OFFSET_SOURCE.source_type) continue
    if (isUnder(l.account.code, SOCIAL_SECURITY)) premiums = premiums.add(l.credit)
    else taxes = taxes.add(l.credit)
  }
  for (const period of await deps.t.periods.find({ fiscal_year_id: year.id })) {
    if (period.start_date < s.from || period.end_date > s.to) continue
    const vat = await vatOf(deps, ctx, period)
    if (!vat) return null
    taxes = taxes.subtract(local(vat.reverseCharge))
  }
  return { amount: taxes.add(premiums).toDecimalString(), rate: '', parts: [part('taxes', taxes), part('social_security', premiums)] }
}

async function suggestionOf(deps: AccountingDeps, ctx: Ctx, c: Calendar, s: TaxSlot, row: TaxFilingRow | undefined): Promise<TaxFilingDetailDto['suggestion']> {
  const year = (await deps.t.years.findOne({ year: Number(s.period.slice(0, 4)) }))!
  if (s.kind === 'vat1' || s.kind === 'vat2') {
    const period = await deps.t.periods.findOne({ start_date: s.from })
    const vat = period && (await vatOf(deps, ctx, period))
    if (!vat) return null
    return s.kind === 'vat1'
      ? { amount: vat.payable, rate: '', parts: [part('output', vat.output), part('deduction', vat.deduction)] }
      : { amount: vat.reverseCharge, rate: '', parts: [part('reverse_charge', vat.reverseCharge)] }
  }
  if (s.kind === 'withholding') return withheld(deps, ctx, year, s)
  const { taxpayerType, taxRate } = c.settings
  // Şahıs işletmesinin yıllık vergisi artan oranlı tarifeye ve diğer gelirlere bağlıdır; burada hesaplanmaz.
  if (s.kind === 'e_ledger' || (s.kind === 'annual' && taxpayerType === 'income')) return null
  const rate = taxpayerType === 'corporate' ? taxRate || DEFAULT_RATE.corporate : DEFAULT_RATE.income
  const inputs = { additions: amountOr(row?.additions ?? ''), deductions: amountOr(row?.deductions ?? ''), losses: amountOr(row?.losses ?? ''), credits: amountOr(row?.credits ?? '') }
  const previous = [...c.filings.values()]
    .filter((f) => f.kind === 'provisional' && f.filed_on && f.period.startsWith(`${year.year}-`) && (s.kind === 'annual' || f.period < s.period))
    .reduce((sum, f) => sum.add(amountOr(f.amount)), ZERO)
  const profit = await profitUntil(deps, year, s.to)
  const { base, tax, payable } = provisionalTax(profit, inputs, rate, previous)
  return {
    amount: payable.toDecimalString(),
    rate,
    parts: [part('profit', profit), ...INPUTS.slice(0, 3).map((k) => part(k as 'additions', inputs[k])), part('base', base), part('tax', tax), part('credits', inputs.credits), part('previous', previous)],
  }
}

async function load(deps: AccountingDeps, id: string): Promise<{ c: Calendar; slot: TaxSlot }> {
  const key = parseTaxFilingId(id)
  const c = key && (await calendar(deps, [key.year]))
  const slot = c?.slots.find((s) => taxFilingId(s) === id)
  if (!c || !slot) throw new NotFoundError(__('Bu dönem vergi takviminde yok; muhasebe parametrelerindeki mükellefiyeti ve takip başlangıcını denetleyin.'))
  return { c, slot }
}

async function detail(deps: AccountingDeps, ctx: Ctx, id: string): Promise<TaxFilingDetailDto> {
  const { c, slot } = await load(deps, id)
  const row = c.filings.get(id)
  const head = await toDto(deps, ctx, c, slot)
  const isVat = slot.kind === 'vat1' || slot.kind === 'vat2'
  const months = (await deps.t.periods.find({}, { orderBy: [['start_date', 'asc']] })).filter((p) => p.start_date >= slot.from && p.end_date <= slot.to)
  const record = isVat && months[0] ? await deps.t.vatReturns.findOne({ period_id: months[0].id }) : undefined
  return {
    ...head,
    suggestion: await suggestionOf(deps, ctx, c, slot, row),
    periodId: isVat ? (months[0]?.id ?? '') : '',
    vatReturnStatus: isVat ? (record?.status ?? 'none') : '',
    unlocked: months.filter((p) => p.status !== 'locked').map((p) => periodName(p.start_date)),
    inputs: { additions: row?.additions ?? '', deductions: row?.deductions ?? '', losses: row?.losses ?? '', credits: row?.credits ?? '' },
    payBy: slot.kind === 'e_ledger' ? '' : head.dueDate,
  }
}

const readKey = (r: InputReader): Ref => ({ id: r.text('id', { required: true, max: 40 }) ?? '', version: r.int('version', { required: true, min: 0 }) ?? 0 })
/** Boş metin alanı temizler; verilmeyen alan değişmez. */
function readMoney(r: InputReader, key: string): string | undefined {
  const text = r.text(key, { pattern: /^(?:\d{1,12}(?:[.,]\d{1,2})?)?$/, patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar') })
  return text === undefined ? undefined : text && local(text.replace(',', '.')).toDecimalString()
}
const given = <T extends object>(values: T) => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> }

export function taxCalendarHandlers(deps: AccountingDeps) {
  const list: QueryHandlerRegistration<{ year?: number; days?: number }, TaxCalendarDto> = {
    query: GetTaxCalendar,
    access: MANAGE,
    validate: validator((r) => given({ year: r.int('year', { min: 2000, max: 2100 }), days: r.int('days', { min: 0, max: 370 }) }) as { year?: number; days?: number }),
    async handle({ year, days = DAYS }, ctx) {
      const { taxTrackingStart } = await loadSettings(deps)
      const years = (await deps.t.years.find({}, { orderBy: [['year', 'desc']] })).map((y) => y.year)
      if (!taxTrackingStart) return { started: false, years, rows: [] }
      if (year === undefined) return { started: true, years, rows: await pendingFilings(deps, ctx, addDays(today(ctx), days)) }
      const c = await calendar(deps, [year])
      const rows: TaxFilingDto[] = []
      for (const s of c.slots) rows.push(await toDto(deps, ctx, c, s))
      return { started: true, years, rows: rows.sort((a, b) => (a.dueDate === b.dueDate ? 0 : a.dueDate < b.dueDate ? -1 : 1)) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TaxFilingDetailDto> = {
    query: GetTaxFiling,
    access: MANAGE,
    validate: validator((r) => ({ id: r.text('id', { required: true, max: 40 }) ?? '' })),
    handle: ({ id }, ctx) => detail(deps, ctx, id),
  }

  async function write(ctx: Ctx, input: Ref, change: (row: TaxFilingRow | undefined, slot: TaxSlot) => Partial<TaxFilingRow>): Promise<void> {
    const { slot } = await load(deps, input.id)
    const row = await deps.t.taxFilings.findOne({ kind: slot.kind, period: slot.period })
    if ((row?.version ?? 0) !== input.version) throw new ConflictError(__('Kayıt siz düzenlerken değişti; sayfayı yenileyin.'))
    const now = ctx.now().toISOString()
    const patch = change(row, slot)
    if (row) await deps.t.taxFilings.updateVersioned({ id: row.id }, input.version, { ...patch, updated_at: now })
    else
      await deps.t.taxFilings.insert({
        id: ctx.newId(), company_id: ctx.companyId!, kind: slot.kind, period: slot.period, due_date: '', filed_on: '', filed_by: null, reference: '', amount: '', note: '',
        additions: '', deductions: '', losses: '', credits: '', ...patch, version: 1, created_at: now, updated_at: now,
      })
  }

  type FileInput = Ref & { filedOn?: string; reference?: string; amount?: string; note?: string }
  const file: CommandHandlerRegistration<FileInput, TaxFilingDetailDto> = {
    command: FileTaxReturn,
    access: MANAGE,
    validate: validator((r) => ({
      ...readKey(r),
      ...given({
        filedOn: r.text('filedOn', { pattern: DATE, patternMessage: __('YYYY-AA-GG') }) || undefined,
        reference: r.text('reference', { max: 60 }),
        amount: readMoney(r, 'amount'),
        note: r.text('note', { max: 500 }),
      }),
    }) as FileInput),
    async handle(input, ctx) {
      const filedOn = input.filedOn ?? today(ctx)
      if (filedOn > today(ctx)) failOn([{ path: 'filedOn', message: __('ileri tarihli olamaz') }])
      await write(ctx, input, (row, slot) => {
        if (row?.filed_on) throw new ConflictError(__('Bu dönem zaten verildi olarak kayıtlı.'))
        if (filedOn <= slot.to) throw new DomainError(__('Dönem bitmeden beyanname verilemez.'))
        return { filed_on: filedOn, filed_by: ctx.principal?.userId ?? null, reference: input.reference ?? '', amount: input.amount ?? '', note: input.note ?? '' }
      })
      await ctx.activity.note(TAX_FILING_RESOURCE, input.id, sourceText('Verildi olarak kaydedildi.'))
      ctx.audit.resource(TAX_FILING_RESOURCE, input.id, { filedOn: { after: filedOn }, amount: { after: input.amount ?? '' }, reference: { after: input.reference ?? '' } })
      return detail(deps, ctx, input.id)
    },
  }
  const reopen: CommandHandlerRegistration<Ref, TaxFilingDetailDto> = {
    command: ReopenTaxReturn,
    access: MANAGE,
    validate: validator(readKey),
    async handle(input, ctx) {
      await write(ctx, input, (row) => {
        if (!row?.filed_on) throw new ConflictError(__('Bu dönem verildi olarak kayıtlı değil.'))
        ctx.audit.resource(TAX_FILING_RESOURCE, input.id, { filedOn: { before: row.filed_on, after: '' }, amount: { before: row.amount, after: '' } })
        return { filed_on: '', filed_by: null, reference: '', amount: '' }
      })
      await ctx.activity.note(TAX_FILING_RESOURCE, input.id, sourceText('Verildi kaydı geri alındı.'))
      return detail(deps, ctx, input.id)
    },
  }
  type SaveInput = Ref & { dueDate?: string } & { [K in (typeof INPUTS)[number]]?: string }
  const save: CommandHandlerRegistration<SaveInput, TaxFilingDetailDto> = {
    command: SaveTaxFiling,
    access: MANAGE,
    validate: validator((r) => {
      const dueDate = r.text('dueDate')
      if (dueDate && !DATE.test(dueDate)) r.issues.push({ path: 'dueDate', message: __('YYYY-AA-GG') })
      return { ...readKey(r), ...given({ dueDate, additions: readMoney(r, 'additions'), deductions: readMoney(r, 'deductions'), losses: readMoney(r, 'losses'), credits: readMoney(r, 'credits') }) } as SaveInput
    }),
    async handle(input, ctx) {
      await write(ctx, input, (row, slot) => {
        if (row?.filed_on) throw new ConflictError(__('Verilmiş beyannamenin kalemleri değişmez; önce verildi kaydını geri alın.'))
        if (input.dueDate && input.dueDate < slot.due) failOn([{ path: 'dueDate', message: __('kanundaki son günden önce olamaz') }])
        return given({ due_date: input.dueDate, additions: input.additions, deductions: input.deductions, losses: input.losses, credits: input.credits })
      })
      ctx.audit.resource(TAX_FILING_RESOURCE, input.id, Object.fromEntries((['dueDate', ...INPUTS] as const).filter((k) => input[k] !== undefined).map((k) => [k, { after: input[k] }])))
      return detail(deps, ctx, input.id)
    },
  }
  return { queries: [list, get], commands: [file, reopen, save] }
}
