import { ConflictError, Money, NotFoundError, ValidationError, __, currentLocale, translated, sourceText } from '@atlas/kernel'
import {
  auditDiff,
  defineJob,
  type CommandHandlerRegistration,
  type HandlerContext,
  type JobContext,
  type JobRegistration,
  type QueryHandlerRegistration,
  type ScheduleRegistration,
} from '@atlas/sdk'
import {
  ResolveTaxes,
  ChangeTaxRate,
  ComputePaymentSchedule,
  ConvertMoney,
  CreatePaymentTerm,
  CreateTax,
  CurrencyRatesImportedV1,
  DeleteManualCurrencyRate,
  GetCurrencyRate,
  GetPaymentTerm,
  GetTax,
  ImportCurrencyRates,
  ListCurrencies,
  ListCurrencyRates,
  ListCurrencyRateHistory,
  ListIncoterms,
  ListPaymentTerms,
  ListTaxCodes,
  ListTaxes,
  ListTaxExemptions,
  ListWithholdingLimits,
  ListWithholdingTypes,
  GetWithholdingLimit,
  SetWithholdingLimit,
  type WithholdingLimitDto,
  RequestCurrencyRateImport,
  SetCurrencyRate,
  UpdateCurrency,
  UpdatePaymentTerm,
  UpdateTax,
  type CurrencyDto,
  type CurrencyRateDto,
  type PaymentTermDto,
  type PaymentTermInput,
  type RateType,
  type TaxDto,
  type TaxExemptionType,
  type TaxInput,
  type TaxScope,
  type TaxType,
  type TcmbRateInput,
} from '../contracts/index.ts'
import {
  addDays,
  assertPaymentTermLines,
  convertAmount,
  formatAmount,
  formatRate,
  parseAmount,
  parseIsoDate,
  parseRate,
  paymentSchedule,
  perUnitRate,
  RATE_TYPES,
  TAX_SCOPES,
  TAX_TYPES,
  type PaymentTermLine,
} from '../domain/finance.ts'
import type {
  CurrencyRateRow,
  CurrencyRow,
  FinanceTables,
  PaymentTermLineRow,
  PaymentTermRow,
  RateSource,
  TaxRow,
} from './ports/finance-store.ts'
import { ID, InputReader } from './validate.ts'

/** Finansal ana veri handler'larının bağımlılıkları (composition root'ta kurulur). */
export interface FinanceDeps {
  readonly f: FinanceTables
}

const CURRENCY_MANAGE = { permission: 'base.currency.manage' } as const
const TAX_MANAGE = { permission: 'base.tax.manage' } as const
const MASTER_MANAGE = { permission: 'base.master-data.manage' } as const
/** Kur, vergi ve koşul listelerini bütün modüller okur; ekranlar ayrıca okuma izni ister. */
const REFERENCE = { public: true } as const

const CURRENCY_CODE = /^[A-Z]{3}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DECIMAL = /^-?\d+(\.\d+)?$/
const TAX_CODE = /^\d{4}$/
const SHORT_CODE = /^[0-9A-Z]{1,10}$/
const TRY = 'TRY'
const ONE = 1_000_000

const currencyNotFound = (code: string) => new NotFoundError(__('Para birimi bulunamadı: {code}', { code }), { details: { code } })
const taxNotFound = (id: string) => new NotFoundError(__('Vergi bulunamadı.'), { details: { id } })
const termNotFound = (id: string) => new NotFoundError(__('Ödeme koşulu bulunamadı.'), { details: { id } })

// --- Eşleme -------------------------------------------------------------------------------

function toCurrencyDto(r: CurrencyRow): CurrencyDto {
  return {
    code: r.code,
    numericCode: r.numeric_code,
    name: r.name,
    symbol: r.symbol,
    minorUnits: r.minor_units,
    isActive: r.is_active === 1,
    version: r.version,
  }
}

function toRateDto(
  r: Pick<CurrencyRateRow, 'currency_code' | 'rate_date' | 'type' | 'rate' | 'source'>
): CurrencyRateDto {
  return {
    currencyCode: r.currency_code,
    date: r.rate_date,
    type: r.type as RateType,
    rate: formatRate(r.rate),
    source: r.source as CurrencyRateDto['source'],
  }
}

export function rateText(numerator: number, denominator: number): string {
  // 100, 1000, 10000… paydalı oranlar yüzde olarak, diğerleri (tevkifat) kesir olarak gösterilir.
  if (denominator >= 100 && /^10+$/.test(String(denominator))) {
    const digits = String(denominator).length - 3
    const text = formatAmount(numerator, digits)
      .replace('.', ',')
      .replace(/,?0+$/, (m) => (m.startsWith(',') ? '' : m))
    return `%${text}`
  }
  return `${numerator}/${denominator}`
}

function toTaxDto(r: TaxRow): TaxDto {
  return {
    id: r.id,
    type: r.type as TaxType,
    name: r.name,
    rate: { numerator: r.rate_numerator, denominator: r.rate_denominator },
    rateText: rateText(r.rate_numerator, r.rate_denominator),
    scope: r.scope as TaxScope,
    gibCode: r.gib_code,
    exemptionCode: r.exemption_code,
    withholdingCode: r.withholding_code,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    replacedById: r.replaced_by_id,
    isActive: r.is_active === 1,
    version: r.version,
  }
}

const percentText = (p: number) => `%${formatAmount(p, 2).replace(/\.00$/, '').replace('.', ',')}`

function lineText(l: PaymentTermLine): string {
  const when = l.days === 0 && l.dayOfMonth === 0 ? __('peşin') : l.days === 0 ? '' : __('{days} gün', { days: l.days })
  const shift = l.dayOfMonth > 0 ? __('ayın {dayOfMonth}. günü', { dayOfMonth: l.dayOfMonth }) : ''
  return [when, shift].filter(Boolean).join(', ')
}

export function paymentTermSummary(lines: readonly PaymentTermLine[]): string {
  if (lines.length === 1 && lines[0]!.percent === 10000) {
    const t = lineText(lines[0]!)
    return t.charAt(0).toLocaleUpperCase(currentLocale()) + t.slice(1)
  }
  return lines.map((l) => `${percentText(l.percent)} ${lineText(l)}`).join(', ')
}

function toLine(r: PaymentTermLineRow): PaymentTermLine {
  return { percent: r.percent, days: r.days, dayOfMonth: r.day_of_month }
}

function toTermDto(r: PaymentTermRow, lineRows: readonly PaymentTermLineRow[]): PaymentTermDto {
  const lines = [...lineRows].sort((a, b) => a.sequence - b.sequence).map(toLine)
  return {
    id: r.id,
    name: r.name,
    lines: lines.map((l) => ({ percent: formatAmount(l.percent, 2), days: l.days, dayOfMonth: l.dayOfMonth })),
    summary: paymentTermSummary(lines),
    isActive: r.is_active === 1,
    version: r.version,
  }
}

// --- Yardımcılar --------------------------------------------------------------------------

function checkDate(r: InputReader, path: string, required: boolean): string | undefined {
  const value = r.text(path, { required, pattern: DATE, patternMessage: __('YYYY-MM-DD olmalı') })
  if (value && DATE.test(value)) {
    try {
      parseIsoDate(value)
    } catch {
      r.issues.push({ path, message: __('geçerli bir tarih değil') })
    }
  }
  return value || undefined
}

function oneOf<T extends string>(r: InputReader, path: string, values: readonly T[], required: boolean): T | undefined {
  const value = r.text(path, { required })
  if (value && !values.includes(value as T)) r.issues.push({ path, message: __('geçersiz değer') })
  return (value || undefined) as T | undefined
}

async function requireCurrency(deps: FinanceDeps, code: string): Promise<CurrencyRow> {
  const row = await deps.f.currencies.findOne({ code })
  if (!row) throw currencyNotFound(code)
  return row
}

/** Verilen gün için geçerli kur satırı (o gün veya öncesi; aynı gün elle girilen öncelikli). */
async function effectiveRate(
  deps: FinanceDeps,
  currencyCode: string,
  date: string,
  type: RateType
): Promise<CurrencyRateRow | undefined> {
  const rows = (await deps.f.rates.find({ currency_code: currencyCode, type })).filter((r) => r.rate_date <= date)
  rows.sort((a, b) =>
    a.rate_date === b.rate_date ? (a.source === 'manual' ? -1 : 1) : a.rate_date < b.rate_date ? 1 : -1
  )
  return rows[0]
}

async function rateOrFail(
  deps: FinanceDeps,
  currencyCode: string,
  date: string,
  type: RateType
): Promise<CurrencyRateDto> {
  if (currencyCode === TRY) return { currencyCode, date, type, rate: formatRate(ONE), source: 'manual' }
  const row = await effectiveRate(deps, currencyCode, date, type)
  if (!row)
    throw new NotFoundError(__('{date} veya öncesi için {currencyCode} kuru yok.', { date, currencyCode }), {
      details: { currencyCode, date, type },
    })
  return toRateDto(row)
}

async function upsertRate(
  deps: FinanceDeps,
  ctx: Pick<HandlerContext, 'now' | 'newId'>,
  key: { currency_code: string; rate_date: string; type: string; source: string },
  rate: number
): Promise<boolean> {
  const now = ctx.now().toISOString()
  const existing = await deps.f.rates.findOne(key)
  if (existing) {
    if (existing.rate === rate) return false
    await deps.f.rates.update(key, { rate, version: existing.version + 1, updated_at: now })
    return true
  }
  await deps.f.rates.insert({ id: ctx.newId(), ...key, rate, version: 1, created_at: now, updated_at: now })
  return true
}

async function taxesOf(deps: FinanceDeps, companyId: string): Promise<TaxRow[]> {
  return deps.f.taxes.find({ company_id: companyId })
}

async function findTax(deps: FinanceDeps, companyId: string, id: string): Promise<TaxRow> {
  const row = await deps.f.taxes.findOne({ id, company_id: companyId })
  if (!row) throw taxNotFound(id)
  return row
}

/** Aynı tür ve adlı vergilerin geçerlilik aralıkları çakışmamalı. */
async function assertNoOverlap(
  deps: FinanceDeps,
  companyId: string,
  candidate: { id?: string; type: string; name: string; valid_from: string; valid_to: string }
): Promise<void> {
  const end = (v: string) => v || '9999-12-31'
  for (const t of await taxesOf(deps, companyId)) {
    if (t.id === candidate.id || t.type !== candidate.type) continue
    if (t.name.toLocaleLowerCase('tr') !== candidate.name.toLocaleLowerCase('tr')) continue
    if (t.valid_from <= end(candidate.valid_to) && candidate.valid_from <= end(t.valid_to)) {
      throw new ConflictError(
        __('"{name}" adlı vergi {valid_from} – {valid_to} aralığında zaten tanımlı.', { name: candidate.name, valid_from: t.valid_from, valid_to: t.valid_to || __('süresiz') })
      )
    }
  }
}

async function assertTaxCodes(
  deps: FinanceDeps,
  input: { gibCode?: string | undefined; exemptionCode?: string | undefined; withholdingCode?: string | undefined }
): Promise<void> {
  if (input.gibCode && !(await deps.f.taxCodes.findOne({ code: input.gibCode }))) {
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'gibCode', message: __('GİB vergi kodu listesinde yok') }])
  }
  if (input.exemptionCode && !(await deps.f.exemptions.findOne({ code: input.exemptionCode }))) {
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'exemptionCode', message: __('istisna kodu listesinde yok') }])
  }
  if (input.withholdingCode && !(await deps.f.withholdingTypes.findOne({ code: input.withholdingCode }))) {
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'withholdingCode', message: __('tevkifat kodu listesinde yok') }])
  }
}

/** Tevkifat oranı yasada iş türüne bağlıdır: vergi kaydının oranı seçilen kodun oranıyla aynı olmalı. */
async function assertWithholdingRate(
  deps: FinanceDeps,
  code: string,
  numerator: number,
  denominator: number
): Promise<void> {
  if (!code) return
  const type = await deps.f.withholdingTypes.findOne({ code })
  if (type && type.numerator * denominator !== numerator * type.denominator) {
    throw new ValidationError(__('Geçersiz girdi'), [
      { path: 'rateNumerator', message: __('{code} kodunun tevkifat oranı {numerator}/{denominator}', { code, numerator: type.numerator, denominator: type.denominator }) },
    ])
  }
}

function readRate(r: InputReader): { numerator: number; denominator: number } {
  const numerator = r.int('rateNumerator', { required: true, min: 0, max: 1_000_000 }) ?? 0
  const denominator = r.int('rateDenominator', { required: true, min: 1, max: 1_000_000 }) ?? 1
  if (numerator > denominator) r.issues.push({ path: 'rateNumerator', message: __('oran %100’ü aşamaz') })
  return { numerator, denominator }
}

// --- Şirket varsayılanları ------------------------------------------------------------------

const VAT_HISTORY_START = '2008-01-01'
// 2023/7346 sayılı Cumhurbaşkanı Kararı: %8 → %10, %18 → %20 (10.07.2023).
const VAT_2023 = '2023-07-10'
const STOPAJ_2009 = '2009-02-03'
const STOPAJ_RATES: ReadonlyArray<readonly [string, number]> = translated([
  ['Stopaj %20 (serbest meslek)', 20],
  ['Stopaj %17 (telif)', 17],
  ['Stopaj %2 (esnaf, hurda ve imalat)', 2],
  ['Stopaj %5 (esnaf, diğer mal)', 5],
  ['Stopaj %10 (esnaf, hizmet)', 10],
])

/**
 * Yeni şirkete varsayılan KDV oranlarını (geçmiş oranlar dahil) ve sık kullanılan ödeme
 * koşullarını yükler (Base kabul ölçütü 1). Kurulum ve şirket oluşturma çağırır.
 */
export async function seedFinanceDefaults(
  deps: FinanceDeps,
  companyId: string,
  ctx: Pick<HandlerContext, 'now' | 'newId'>
): Promise<void> {
  const now = ctx.now().toISOString()
  const tax = (name: string, numerator: number, from: string, to = ''): TaxRow => ({
    id: ctx.newId(),
    company_id: companyId,
    type: 'vat',
    name,
    rate_numerator: numerator,
    rate_denominator: 100,
    scope: 'both',
    gib_code: '0015',
    exemption_code: '',
    withholding_code: '',
    valid_from: from,
    valid_to: to,
    replaced_by_id: '',
    is_active: 1,
    version: 1,
    created_at: now,
    updated_at: now,
  })
  const vat20 = tax('KDV %20', 20, VAT_2023)
  const vat10 = tax('KDV %10', 10, VAT_2023)
  const rows = [
    vat20,
    vat10,
    tax('KDV %1', 1, VAT_HISTORY_START),
    tax('KDV %0', 0, VAT_HISTORY_START),
    { ...tax('KDV %18', 18, VAT_HISTORY_START, addDays(VAT_2023, -1)), replaced_by_id: vat20.id },
    { ...tax('KDV %8', 8, VAT_HISTORY_START, addDays(VAT_2023, -1)), replaced_by_id: vat10.id },
  ]
  // Gelir vergisi stopajı (2009/14592 sayılı karar): serbest meslek makbuzu ve gider pusulası.
  const stopaj = (name: string, rate: number): TaxRow => ({ ...tax(name, rate, STOPAJ_2009), type: 'income_withholding', scope: 'purchase', gib_code: '0003' })
  rows.push(...STOPAJ_RATES.map(([name, rate]) => stopaj(name, rate)))
  for (const row of rows) await deps.f.taxes.insert(row)

  const terms: Array<[string, Array<[number, number]>]> = [
    [sourceText('Peşin'), [[10000, 0]]],
    [sourceText('15 gün'), [[10000, 15]]],
    [sourceText('30 gün'), [[10000, 30]]],
    [sourceText('60 gün'), [[10000, 60]]],
    [
      sourceText('%50 peşin, %50 30 gün'),
      [
        [5000, 0],
        [5000, 30],
      ],
    ],
  ]
  for (const [name, lines] of terms) {
    const id = ctx.newId()
    await deps.f.paymentTerms.insert({
      id,
      company_id: companyId,
      name,
      is_active: 1,
      version: 1,
      created_at: now,
      updated_at: now,
    })
    for (const [i, [percent, days]] of lines.entries()) {
      await deps.f.paymentTermLines.insert({
        id: ctx.newId(),
        term_id: id,
        sequence: i + 1,
        percent,
        days,
        day_of_month: 0,
      })
    }
  }
}

// --- Sorgular -----------------------------------------------------------------------------

export function financeQueryHandlers(deps: FinanceDeps) {
  const listCurrencies: QueryHandlerRegistration<{ includeInactive?: boolean }, CurrencyDto[]> = {
    query: ListCurrencies,
    access: REFERENCE,
    requiresCompany: false,
    async handle(input) {
      const rows = await deps.f.currencies.find(input?.includeInactive ? {} : { is_active: 1 }, {
        orderBy: [['code', 'asc']],
      })
      // TL her zaman başta.
      return rows.map(toCurrencyDto).sort((a, b) => (a.code === TRY ? -1 : b.code === TRY ? 1 : 0))
    },
  }

  const listRates: QueryHandlerRegistration<{ date?: string; currencyCode?: string }, CurrencyRateDto[]> = {
    query: ListCurrencyRates,
    access: REFERENCE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const date = checkDate(r, 'date', false)
      const currencyCode = r.text('currencyCode', { pattern: CURRENCY_CODE })
      r.done()
      return { ...(date ? { date } : {}), ...(currencyCode ? { currencyCode } : {}) }
    },
    async handle(input) {
      const rows = await deps.f.rates.find(input.currencyCode ? { currency_code: input.currencyCode } : {})
      const date = input.date ?? rows.reduce((max, r) => (r.rate_date > max ? r.rate_date : max), '')
      if (!date) return []
      // Her para birimi ve tür için o güne kadarki son kur; aynı gün elle girilen öncelikli.
      const best = new Map<string, CurrencyRateRow>()
      for (const r of rows) {
        if (r.rate_date > date) continue
        const key = `${r.currency_code}|${r.type}`
        const current = best.get(key)
        if (
          !current ||
          r.rate_date > current.rate_date ||
          (r.rate_date === current.rate_date && r.source === 'manual')
        ) {
          best.set(key, r)
        }
      }
      const order = new Map(RATE_TYPES.map((t, i) => [t, i]))
      return [...best.values()]
        .sort((a, b) =>
          a.currency_code === b.currency_code
            ? (order.get(a.type as RateType) ?? 9) - (order.get(b.type as RateType) ?? 9)
            : a.currency_code.localeCompare(b.currency_code)
        )
        .map(toRateDto)
    },
  }

  const rateHistory: QueryHandlerRegistration<
    { currencyCode: string; type?: RateType; limit?: number },
    CurrencyRateDto[]
  > = {
    query: ListCurrencyRateHistory,
    access: REFERENCE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const currencyCode = r.text('currencyCode', { required: true, pattern: CURRENCY_CODE }) ?? ''
      const type = oneOf(r, 'type', RATE_TYPES, false) ?? 'buying'
      const limit = r.int('limit', { min: 1, max: 60 }) ?? 10
      r.done()
      return { currencyCode, type, limit }
    },
    async handle(input) {
      const rows = await deps.f.rates.find({ currency_code: input.currencyCode, type: input.type ?? 'buying' })
      const byDate = new Map<string, CurrencyRateRow>()
      for (const r of rows) {
        const current = byDate.get(r.rate_date)
        if (!current || r.source === 'manual') byDate.set(r.rate_date, r)
      }
      return [...byDate.values()]
        .sort((a, b) => b.rate_date.localeCompare(a.rate_date))
        .slice(0, input.limit ?? 10)
        .map(toRateDto)
    },
  }

  const getRate: QueryHandlerRegistration<{ currencyCode: string; date: string; type?: RateType }, CurrencyRateDto> = {
    query: GetCurrencyRate,
    access: REFERENCE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const currencyCode = r.text('currencyCode', { required: true, pattern: CURRENCY_CODE }) ?? ''
      const date = checkDate(r, 'date', true) ?? ''
      const type = oneOf(r, 'type', RATE_TYPES, false) ?? 'buying'
      r.done()
      return { currencyCode, date, type }
    },
    async handle(input) {
      await requireCurrency(deps, input.currencyCode)
      return rateOrFail(deps, input.currencyCode, input.date, input.type ?? 'buying')
    },
  }

  const convert: QueryHandlerRegistration<
    { amount: string; from: string; to: string; date: string; type?: RateType },
    { amount: string; currency: string; rates: readonly CurrencyRateDto[] }
  > = {
    query: ConvertMoney,
    access: REFERENCE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const amount =
        r.text('amount', { required: true, pattern: DECIMAL, patternMessage: __('ondalık sayı olmalı (ör. 1250.50)') }) ??
        ''
      const from = r.text('from', { required: true, pattern: CURRENCY_CODE }) ?? ''
      const to = r.text('to', { required: true, pattern: CURRENCY_CODE }) ?? ''
      const date = checkDate(r, 'date', true) ?? ''
      const type = oneOf(r, 'type', RATE_TYPES, false) ?? 'buying'
      r.done()
      return { amount, from, to, date, type }
    },
    async handle(input) {
      const [fromCurrency, toCurrency] = await Promise.all([
        requireCurrency(deps, input.from),
        requireCurrency(deps, input.to),
      ])
      const type = input.type ?? 'buying'
      const amountMinor = parseAmount(input.amount, fromCurrency.minor_units)
      if (input.from === input.to) {
        return { amount: formatAmount(amountMinor, fromCurrency.minor_units), currency: input.to, rates: [] }
      }
      const fromRate = await rateOrFail(deps, input.from, input.date, type)
      const toRate = await rateOrFail(deps, input.to, input.date, type)
      const converted = convertAmount(
        amountMinor,
        { exponent: fromCurrency.minor_units, rate: parseRate(fromRate.rate) },
        { exponent: toCurrency.minor_units, rate: parseRate(toRate.rate) }
      )
      return {
        amount: formatAmount(converted, toCurrency.minor_units),
        currency: input.to,
        rates: [fromRate, toRate].filter((r) => r.currencyCode !== TRY),
      }
    },
  }

  const listTaxCodes: QueryHandlerRegistration<Record<string, never>, Array<{ code: string; name: string }>> = {
    query: ListTaxCodes,
    access: REFERENCE,
    requiresCompany: false,
    async handle() {
      return (await deps.f.taxCodes.find({}, { orderBy: [['code', 'asc']] })).map((r) => ({
        code: r.code,
        name: r.name,
      }))
    },
  }

  const listExemptions: QueryHandlerRegistration<Record<string, never>, ReturnType<typeof exemptionDto>[]> = {
    query: ListTaxExemptions,
    access: REFERENCE,
    requiresCompany: false,
    async handle() {
      return (await deps.f.exemptions.find({ is_active: 1 }, { orderBy: [['code', 'asc']] })).map(exemptionDto)
    },
  }

  const listWithholding: QueryHandlerRegistration<Record<string, never>, ReturnType<typeof withholdingDto>[]> = {
    query: ListWithholdingTypes,
    access: REFERENCE,
    requiresCompany: false,
    async handle() {
      return (await deps.f.withholdingTypes.find({ is_active: 1 }, { orderBy: [['code', 'asc']] })).map(withholdingDto)
    },
  }

  const listLimits: QueryHandlerRegistration<Record<string, never>, WithholdingLimitDto[]> = {
    query: ListWithholdingLimits,
    access: REFERENCE,
    requiresCompany: false,
    handle: () => withholdingLimits(deps),
  }

  const getLimit: QueryHandlerRegistration<{ date: string }, WithholdingLimitDto | null> = {
    query: GetWithholdingLimit,
    access: REFERENCE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const date = checkDate(r, 'date', true) ?? ''
      r.done()
      return { date }
    },
    handle: async (input) => (await withholdingLimits(deps)).find((l) => l.validFrom <= input.date) ?? null,
  }

  const listTaxes: QueryHandlerRegistration<{ type?: TaxType; date?: string; includeInactive?: boolean }, TaxDto[]> = {
    query: ListTaxes,
    access: REFERENCE,
    validate(input) {
      const r = new InputReader(input)
      const type = oneOf(r, 'type', TAX_TYPES, false)
      const date = checkDate(r, 'date', false)
      const includeInactive = r.bool('includeInactive')
      r.done()
      return { ...(type ? { type } : {}), ...(date ? { date } : {}), ...(includeInactive ? { includeInactive } : {}) }
    },
    async handle(input, ctx) {
      const order = new Map(TAX_TYPES.map((t, i) => [t, i]))
      return (await taxesOf(deps, ctx.companyId!))
        .filter((t) => !input.type || t.type === input.type)
        .filter((t) => input.includeInactive || t.is_active === 1)
        .filter((t) => !input.date || (t.valid_from <= input.date && (!t.valid_to || t.valid_to >= input.date)))
        .sort(
          (a, b) =>
            (order.get(a.type as TaxType) ?? 9) - (order.get(b.type as TaxType) ?? 9) ||
            (a.valid_to === '' ? 0 : 1) - (b.valid_to === '' ? 0 : 1) ||
            b.rate_numerator * a.rate_denominator - a.rate_numerator * b.rate_denominator
        )
        .map(toTaxDto)
    },
  }

  const resolveTaxes: QueryHandlerRegistration<
    { taxIds: readonly string[]; date: string; direction: 'sale' | 'purchase' },
    TaxDto[]
  > = {
    query: ResolveTaxes,
    access: REFERENCE,
    validate(input) {
      const r = new InputReader(input)
      const taxIds = r.list('taxIds', { pattern: ID, max: 50 })
      if (taxIds.length === 0) r.issues.push({ path: 'taxIds', message: __('en az bir vergi gerekli') })
      const date = checkDate(r, 'date', true) ?? ''
      const direction = r.text('direction', { required: true }) ?? ''
      if (direction && direction !== 'sale' && direction !== 'purchase') {
        r.issues.push({ path: 'direction', message: __('sale ya da purchase olmalı') })
      }
      r.done()
      return { taxIds, date, direction: direction as 'sale' | 'purchase' }
    },
    async handle(input, ctx) {
      const all = await taxesOf(deps, ctx.companyId!)
      const byId = new Map(all.map((t) => [t.id, t]))
      return input.taxIds.map((id) => {
        const start = byId.get(id)
        if (!start) throw taxNotFound(id)
        // Oran zinciri: replaced_by_id ileri, onu gösterenler geri.
        const lineage = new Set<string>([id])
        const queue = [id]
        while (queue.length) {
          const current = byId.get(queue.pop()!)!
          const linked = [
            current.replaced_by_id,
            ...all.filter((t) => t.replaced_by_id === current.id).map((t) => t.id),
          ]
          for (const next of linked) {
            if (next && byId.has(next) && !lineage.has(next)) {
              lineage.add(next)
              queue.push(next)
            }
          }
        }
        const valid = [...lineage]
          .map((x) => byId.get(x)!)
          .find((t) => t.valid_from <= input.date && (!t.valid_to || t.valid_to >= input.date))
        if (!valid)
          throw new NotFoundError(__('{name} için {date} tarihinde geçerli oran yok.', { name: start.name, date: input.date }), { details: { id } })
        if (valid.scope !== 'both' && valid.scope !== input.direction) {
          throw new ValidationError(
            __('{name} {direction} kullanılamaz.', { name: valid.name, direction: input.direction === 'sale' ? __('satışta') : __('alışta') }),
            [{ path: 'taxIds', message: __('yönle uyumsuz vergi') }]
          )
        }
        return toTaxDto(valid)
      })
    },
  }

  const getTax: QueryHandlerRegistration<{ id: string }, TaxDto> = {
    query: GetTax,
    access: REFERENCE,
    async handle(input, ctx) {
      return toTaxDto(await findTax(deps, ctx.companyId!, String(input?.id ?? '')))
    },
  }

  const loadTerm = async (companyId: string, id: string) => {
    const row = await deps.f.paymentTerms.findOne({ id, company_id: companyId })
    if (!row) throw termNotFound(id)
    return { row, lines: await deps.f.paymentTermLines.find({ term_id: id }) }
  }

  const listTerms: QueryHandlerRegistration<{ includeInactive?: boolean }, PaymentTermDto[]> = {
    query: ListPaymentTerms,
    access: REFERENCE,
    async handle(input, ctx) {
      const rows = (await deps.f.paymentTerms.find({ company_id: ctx.companyId! })).filter(
        (t) => input?.includeInactive || t.is_active === 1
      )
      const out: PaymentTermDto[] = []
      for (const row of rows) out.push(toTermDto(row, await deps.f.paymentTermLines.find({ term_id: row.id })))
      // Tek satırlılar vadeye göre, ardından çok satırlılar.
      const key = (t: PaymentTermDto) => (t.lines.length === 1 ? t.lines[0]!.days : 100_000 + t.lines.length)
      return out.sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name, 'tr'))
    },
  }

  const getTerm: QueryHandlerRegistration<{ id: string }, PaymentTermDto> = {
    query: GetPaymentTerm,
    access: REFERENCE,
    async handle(input, ctx) {
      const { row, lines } = await loadTerm(ctx.companyId!, String(input?.id ?? ''))
      return toTermDto(row, lines)
    },
  }

  const schedule: QueryHandlerRegistration<
    { termId: string; date: string; amount: string; currency: string },
    Array<{ dueDate: string; amount: string; percent: string }>
  > = {
    query: ComputePaymentSchedule,
    access: REFERENCE,
    validate(input) {
      const r = new InputReader(input)
      const termId = r.text('termId', { required: true, pattern: ID }) ?? ''
      const date = checkDate(r, 'date', true) ?? ''
      const amount = r.text('amount', { required: true, pattern: DECIMAL, patternMessage: __('ondalık sayı olmalı') }) ?? ''
      const currency = r.text('currency', { required: true, pattern: CURRENCY_CODE }) ?? ''
      r.done()
      return { termId, date, amount, currency }
    },
    async handle(input, ctx) {
      const { lines } = await loadTerm(ctx.companyId!, input.termId)
      const currency = await requireCurrency(deps, input.currency)
      const parts = paymentSchedule(
        input.date,
        parseAmount(input.amount, currency.minor_units),
        [...lines].sort((a, b) => a.sequence - b.sequence).map(toLine)
      )
      return parts.map((p) => ({
        dueDate: p.dueDate,
        amount: formatAmount(p.amount, currency.minor_units),
        percent: formatAmount(p.percent, 2),
      }))
    },
  }

  const listIncoterms: QueryHandlerRegistration<
    Record<string, never>,
    Array<{ code: string; name: string; transport: 'any' | 'sea' }>
  > = {
    query: ListIncoterms,
    access: REFERENCE,
    requiresCompany: false,
    async handle() {
      return (await deps.f.incoterms.find({ is_active: 1 }, { orderBy: [['sequence', 'asc']] })).map((r) => ({
        code: r.code,
        name: r.name,
        transport: r.transport as 'any' | 'sea',
      }))
    },
  }

  return [
    listCurrencies,
    listRates,
    rateHistory,
    getRate,
    convert,
    listTaxCodes,
    listExemptions,
    listWithholding,
    listLimits,
    getLimit,
    listTaxes,
    getTax,
    resolveTaxes,
    listTerms,
    getTerm,
    schedule,
    listIncoterms,
  ]
}

function exemptionDto(r: { code: string; name: string; type: string }) {
  return { code: r.code, name: r.name, type: r.type as TaxExemptionType }
}

/** Yeniden eskiye: tarihte geçerli olan, tarihi geçmeyen ilk kayıttır. */
const withholdingLimits = async (deps: FinanceDeps): Promise<WithholdingLimitDto[]> =>
  (await deps.f.withholdingLimits.find({}, { orderBy: [['valid_from', 'desc']] })).map((r) => ({
    validFrom: r.valid_from,
    amount: r.amount,
  }))

function withholdingDto(r: { code: string; name: string; numerator: number; denominator: number }) {
  return { code: r.code, name: r.name, rate: { numerator: r.numerator, denominator: r.denominator } }
}

// --- Komutlar -----------------------------------------------------------------------------

export function financeCommandHandlers(deps: FinanceDeps) {
  const updateCurrency: CommandHandlerRegistration<
    { code: string; version: number; name?: string; symbol?: string; isActive?: boolean },
    CurrencyDto
  > = {
    command: UpdateCurrency,
    access: CURRENCY_MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const code = r.text('code', { required: true, pattern: CURRENCY_CODE }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const name = r.text('name', { max: 100 })
      const symbol = r.text('symbol', { max: 8 })
      const isActive = r.bool('isActive')
      if (name === '') r.issues.push({ path: 'name', message: __('zorunlu') })
      r.done()
      return {
        code,
        version,
        ...(name ? { name } : {}),
        ...(symbol !== undefined ? { symbol } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      }
    },
    async handle(input, ctx) {
      const before = await requireCurrency(deps, input.code)
      if (input.code === TRY && input.isActive === false) throw new ConflictError(__('Türk lirası pasife alınamaz.'))
      const patch = {
        name: input.name ?? before.name,
        symbol: input.symbol ?? before.symbol,
        is_active: input.isActive === undefined ? before.is_active : input.isActive ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.f.currencies.updateVersioned({ code: input.code }, input.version, patch)
      ctx.audit.resource(
        'currency',
        input.code,
        auditDiff(before, { ...before, ...patch }, ['name', 'symbol', 'is_active'])
      )
      return toCurrencyDto({ ...before, ...patch, version })
    },
  }

  const setRate: CommandHandlerRegistration<
    { currencyCode: string; date: string; type: RateType; rate: string },
    CurrencyRateDto
  > = {
    command: SetCurrencyRate,
    access: CURRENCY_MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const currencyCode = r.text('currencyCode', { required: true, pattern: CURRENCY_CODE }) ?? ''
      const date = checkDate(r, 'date', true) ?? ''
      const type = oneOf(r, 'type', RATE_TYPES, true) ?? 'buying'
      const rate =
        r.text('rate', {
          required: true,
          pattern: /^\d+([.,]\d{1,6})?$/,
          patternMessage: __('pozitif sayı, en çok 6 ondalık'),
        }) ?? ''
      r.done()
      return { currencyCode, date, type, rate: rate.replace(',', '.') }
    },
    async handle(input, ctx) {
      if (input.currencyCode === TRY) throw new ValidationError(__('Türk lirası için kur girilmez.'))
      await requireCurrency(deps, input.currencyCode)
      const rate = parseRate(input.rate)
      const key = { currency_code: input.currencyCode, rate_date: input.date, type: input.type, source: 'manual' }
      await upsertRate(deps, ctx, key, rate)
      ctx.audit.resource('currency-rate', `${input.currencyCode}/${input.date}/${input.type}`, {
        rate: { after: formatRate(rate) },
      })
      return toRateDto({ ...key, rate })
    },
  }

  const setWithholdingLimit: CommandHandlerRegistration<WithholdingLimitDto, WithholdingLimitDto> = {
    command: SetWithholdingLimit,
    access: TAX_MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const validFrom = checkDate(r, 'validFrom', true) ?? ''
      const text =
        r.text('amount', {
          required: true,
          pattern: /^\d{1,12}([.,]\d{1,2})?$/,
          patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar'),
        }) ?? ''
      r.done()
      return { validFrom, amount: Money.parse(text.replace(',', '.'), TRY).toDecimalString() }
    },
    async handle(input, ctx) {
      const before = await deps.f.withholdingLimits.findOne({ valid_from: input.validFrom })
      if (before) await deps.f.withholdingLimits.update({ valid_from: input.validFrom }, { amount: input.amount })
      else await deps.f.withholdingLimits.insert({ valid_from: input.validFrom, amount: input.amount })
      ctx.audit.resource('withholding-limit', input.validFrom, {
        amount: { before: before?.amount ?? null, after: input.amount },
      })
      return input
    },
  }

  const deleteManualRate: CommandHandlerRegistration<
    { currencyCode: string; date: string; type: RateType },
    { deleted: boolean }
  > = {
    command: DeleteManualCurrencyRate,
    access: CURRENCY_MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const currencyCode = r.text('currencyCode', { required: true, pattern: CURRENCY_CODE }) ?? ''
      const date = checkDate(r, 'date', true) ?? ''
      const type = oneOf(r, 'type', RATE_TYPES, true) ?? 'buying'
      r.done()
      return { currencyCode, date, type }
    },
    async handle(input, ctx) {
      const key = { currency_code: input.currencyCode, rate_date: input.date, type: input.type, source: 'manual' }
      const existing = await deps.f.rates.findOne(key)
      if (!existing) return { deleted: false }
      await deps.f.rates.delete(key)
      ctx.audit.resource('currency-rate', `${input.currencyCode}/${input.date}/${input.type}`, {
        rate: { before: formatRate(existing.rate) },
      })
      return { deleted: true }
    },
  }

  const importRates: CommandHandlerRegistration<
    { date: string; rates: readonly TcmbRateInput[] },
    { date: string; currencies: readonly string[]; written: number }
  > = {
    command: ImportCurrencyRates,
    access: CURRENCY_MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const date = checkDate(r, 'date', true) ?? ''
      const raw = (input as { rates?: unknown } | null)?.rates
      if (!Array.isArray(raw) || raw.length === 0) r.issues.push({ path: 'rates', message: __('en az bir kur olmalı') })
      const rates: TcmbRateInput[] = []
      for (const [i, item] of (Array.isArray(raw) ? raw : []).entries()) {
        const ir = new InputReader(item)
        const currencyCode = ir.text('currencyCode', { required: true, pattern: CURRENCY_CODE }) ?? ''
        const unit = ir.int('unit', { required: true, min: 1, max: 1_000_000 }) ?? 1
        const values: Record<string, string> = {}
        for (const key of ['forexBuying', 'forexSelling', 'banknoteBuying', 'banknoteSelling'] as const) {
          const v = ir.text(key, { pattern: /^\d+(\.\d{1,6})?$/ })
          if (v) values[key] = v
        }
        r.absorb(`rates[${i}]`, ir)
        rates.push({ currencyCode, unit, ...values })
      }
      r.done()
      return { date, rates }
    },
    async handle(input, ctx) {
      const known = new Set((await deps.f.currencies.find({})).map((c) => c.code))
      const types: Array<[keyof TcmbRateInput, RateType]> = [
        ['forexBuying', 'buying'],
        ['forexSelling', 'selling'],
        ['banknoteBuying', 'effective_buying'],
        ['banknoteSelling', 'effective_selling'],
      ]
      const currencies: string[] = []
      let written = 0
      for (const item of input.rates) {
        if (!known.has(item.currencyCode) || item.currencyCode === TRY) continue
        let any = false
        for (const [field, type] of types) {
          const value = item[field]
          if (typeof value !== 'string') continue
          const key = { currency_code: item.currencyCode, rate_date: input.date, type, source: 'tcmb' }
          if (await upsertRate(deps, ctx, key, perUnitRate(value, item.unit))) written += 1
          any = true
        }
        if (any) currencies.push(item.currencyCode)
      }
      if (written > 0)
        ctx.publish(CurrencyRatesImportedV1, { date: input.date, currencies }, { aggregateId: input.date })
      return { date: input.date, currencies, written }
    },
  }

  const requestImport: CommandHandlerRegistration<{ date?: string }, { queued: true }> = {
    command: RequestCurrencyRateImport,
    access: CURRENCY_MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const date = checkDate(r, 'date', false)
      r.done()
      return date ? { date } : {}
    },
    async handle(input, ctx) {
      await ctx.jobs.enqueue(ImportTcmbRatesJob, input.date ? { date: input.date } : {}, {
        uniqueKey: input.date ?? 'today',
      })
      return { queued: true }
    },
  }

  const readTaxInput = (input: unknown): TaxInput => {
    const r = new InputReader(input)
    const type = oneOf(r, 'type', TAX_TYPES, true) ?? 'vat'
    const name = r.text('name', { required: true, max: 100 }) ?? ''
    const rate = readRate(r)
    const scope = oneOf<TaxScope>(r, 'scope', TAX_SCOPES, true) ?? 'both'
    const gibCode = r.text('gibCode', { pattern: TAX_CODE, patternMessage: __('4 haneli GİB vergi kodu') })
    const exemptionCode = r.text('exemptionCode', { pattern: SHORT_CODE })
    const withholdingCode = r.text('withholdingCode', { pattern: SHORT_CODE })
    const validFrom = checkDate(r, 'validFrom', true) ?? ''
    const validTo = checkDate(r, 'validTo', false)
    if (validTo && validFrom && validTo < validFrom)
      r.issues.push({ path: 'validTo', message: __('başlangıçtan önce olamaz') })
    if (type === 'withholding_vat' && !withholdingCode)
      r.issues.push({ path: 'withholdingCode', message: __('tevkifatta zorunlu') })
    r.done()
    return {
      type,
      name,
      rateNumerator: rate.numerator,
      rateDenominator: rate.denominator,
      scope,
      ...(gibCode ? { gibCode } : {}),
      ...(exemptionCode ? { exemptionCode } : {}),
      ...(withholdingCode ? { withholdingCode } : {}),
      validFrom,
      ...(validTo ? { validTo } : {}),
    }
  }

  const createTax: CommandHandlerRegistration<TaxInput, TaxDto> = {
    command: CreateTax,
    access: TAX_MANAGE,
    validate: readTaxInput,
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      await assertTaxCodes(deps, input)
      if (input.type === 'withholding_vat') {
        await assertWithholdingRate(deps, input.withholdingCode ?? '', input.rateNumerator, input.rateDenominator)
      }
      const now = ctx.now().toISOString()
      const row: TaxRow = {
        id: ctx.newId(),
        company_id: companyId,
        type: input.type,
        name: input.name,
        rate_numerator: input.rateNumerator,
        rate_denominator: input.rateDenominator,
        scope: input.scope,
        gib_code: input.gibCode ?? '',
        exemption_code: input.exemptionCode ?? '',
        withholding_code: input.withholdingCode ?? '',
        valid_from: input.validFrom,
        valid_to: input.validTo ?? '',
        replaced_by_id: '',
        is_active: 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await assertNoOverlap(deps, companyId, row)
      await deps.f.taxes.insert(row)
      ctx.audit.resource('tax', row.id)
      return toTaxDto(row)
    },
  }

  type TaxUpdate = {
    id: string
    version: number
    name?: string
    scope?: TaxScope
    gibCode?: string
    exemptionCode?: string
    withholdingCode?: string
    validTo?: string
    isActive?: boolean
  }
  const updateTax: CommandHandlerRegistration<TaxUpdate, TaxDto> = {
    command: UpdateTax,
    access: TAX_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const name = r.text('name', { max: 100 })
      if (name === '') r.issues.push({ path: 'name', message: __('zorunlu') })
      const scope = oneOf<TaxScope>(r, 'scope', TAX_SCOPES, false)
      const gibCode = r.text('gibCode', { pattern: TAX_CODE, patternMessage: __('4 haneli GİB vergi kodu') })
      const exemptionCode = r.text('exemptionCode', { pattern: SHORT_CODE })
      const withholdingCode = r.text('withholdingCode', { pattern: SHORT_CODE })
      const validTo = r.text('validTo', { pattern: DATE, patternMessage: __('YYYY-MM-DD olmalı') })
      const isActive = r.bool('isActive')
      r.done()
      const out: TaxUpdate = { id, version }
      if (name) out.name = name
      if (scope) out.scope = scope
      if (gibCode !== undefined) out.gibCode = gibCode
      if (exemptionCode !== undefined) out.exemptionCode = exemptionCode
      if (withholdingCode !== undefined) out.withholdingCode = withholdingCode
      if (validTo !== undefined) out.validTo = validTo
      if (isActive !== undefined) out.isActive = isActive
      return out
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const before = await findTax(deps, companyId, input.id)
      await assertTaxCodes(deps, input)
      if (before.type === 'withholding_vat' && input.withholdingCode !== undefined) {
        await assertWithholdingRate(deps, input.withholdingCode, before.rate_numerator, before.rate_denominator)
      }
      if (input.validTo) parseIsoDate(input.validTo)
      const patch = {
        name: input.name ?? before.name,
        scope: input.scope ?? before.scope,
        gib_code: input.gibCode ?? before.gib_code,
        exemption_code: input.exemptionCode ?? before.exemption_code,
        withholding_code: input.withholdingCode ?? before.withholding_code,
        valid_to: input.validTo ?? before.valid_to,
        is_active: input.isActive === undefined ? before.is_active : input.isActive ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      if (patch.valid_to && patch.valid_to < before.valid_from) {
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'validTo', message: __('başlangıçtan önce olamaz') }])
      }
      if (before.type === 'withholding_vat' && !patch.withholding_code) {
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'withholdingCode', message: __('tevkifatta zorunlu') }])
      }
      await assertNoOverlap(deps, companyId, { ...before, ...patch })
      const version = await deps.f.taxes.updateVersioned({ id: input.id, company_id: companyId }, input.version, patch)
      ctx.audit.resource(
        'tax',
        input.id,
        auditDiff(before, { ...before, ...patch }, [
          'name',
          'scope',
          'gib_code',
          'exemption_code',
          'withholding_code',
          'valid_to',
          'is_active',
        ])
      )
      return toTaxDto({ ...before, ...patch, version })
    },
  }

  const changeRate: CommandHandlerRegistration<
    { id: string; version: number; rateNumerator: number; rateDenominator: number; validFrom: string; name?: string },
    TaxDto
  > = {
    command: ChangeTaxRate,
    access: TAX_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const rate = readRate(r)
      const validFrom = checkDate(r, 'validFrom', true) ?? ''
      const name = r.text('name', { max: 100 })
      r.done()
      return {
        id,
        version,
        rateNumerator: rate.numerator,
        rateDenominator: rate.denominator,
        validFrom,
        ...(name ? { name } : {}),
      }
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const old = await findTax(deps, companyId, input.id)
      if (old.replaced_by_id) throw new ConflictError(__('Bu verginin oranı zaten değiştirilmiş; güncel kaydı kullanın.'))
      if (input.validFrom <= old.valid_from) {
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'validFrom', message: __('{valid_from} tarihinden sonra olmalı', { valid_from: old.valid_from }) },
        ])
      }
      if (old.valid_to && input.validFrom > addDays(old.valid_to, 1)) {
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'validFrom', message: __('verginin geçerliliği {valid_to} tarihinde bitiyor', { valid_to: old.valid_to }) },
        ])
      }
      if (old.rate_numerator * input.rateDenominator === input.rateNumerator * old.rate_denominator) {
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'rateNumerator', message: __('yeni oran mevcut oranla aynı') },
        ])
      }
      if (old.type === 'withholding_vat') {
        await assertWithholdingRate(deps, old.withholding_code, input.rateNumerator, input.rateDenominator)
      }
      const now = ctx.now().toISOString()
      const next: TaxRow = {
        ...old,
        id: ctx.newId(),
        name: input.name ?? old.name,
        rate_numerator: input.rateNumerator,
        rate_denominator: input.rateDenominator,
        valid_from: input.validFrom,
        valid_to: old.valid_to,
        replaced_by_id: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      const closing = { valid_to: addDays(input.validFrom, -1), replaced_by_id: next.id, updated_at: now }
      await deps.f.taxes.updateVersioned({ id: old.id, company_id: companyId }, input.version, closing)
      await assertNoOverlap(deps, companyId, next)
      await deps.f.taxes.insert(next)
      ctx.audit.resource('tax', old.id, auditDiff(old, { ...old, ...closing }, ['valid_to', 'replaced_by_id']))
      ctx.audit.resource('tax', next.id)
      return toTaxDto(next)
    },
  }

  const writeLines = async (termId: string, lines: readonly PaymentTermLine[], ctx: Pick<HandlerContext, 'newId'>) => {
    await deps.f.paymentTermLines.delete({ term_id: termId })
    for (const [i, l] of lines.entries()) {
      await deps.f.paymentTermLines.insert({
        id: ctx.newId(),
        term_id: termId,
        sequence: i + 1,
        percent: l.percent,
        days: l.days,
        day_of_month: l.dayOfMonth,
      })
    }
  }

  const assertTermName = async (companyId: string, name: string, exceptId?: string) => {
    const clash = (await deps.f.paymentTerms.find({ company_id: companyId })).find(
      (t) => t.id !== exceptId && t.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr')
    )
    if (clash) throw new ConflictError(__('"{name}" adlı bir ödeme koşulu zaten var.', { name }))
  }

  const createTerm: CommandHandlerRegistration<PaymentTermInput, PaymentTermDto> = {
    command: CreatePaymentTerm,
    access: MASTER_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const value = readTermInput(r, input)
      r.done()
      assertPaymentTermLines(termLines(value))
      return value
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      await assertTermName(companyId, input.name)
      const now = ctx.now().toISOString()
      const row: PaymentTermRow = {
        id: ctx.newId(),
        company_id: companyId,
        name: input.name,
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.f.paymentTerms.insert(row)
      await writeLines(row.id, termLines(input), ctx)
      ctx.audit.resource('payment-term', row.id)
      return toTermDto(row, await deps.f.paymentTermLines.find({ term_id: row.id }))
    },
  }

  const updateTerm: CommandHandlerRegistration<PaymentTermInput & { id: string; version: number }, PaymentTermDto> = {
    command: UpdatePaymentTerm,
    access: MASTER_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTermInput(r, input)
      r.done()
      assertPaymentTermLines(termLines(value))
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const companyId = ctx.companyId!
      const before = await deps.f.paymentTerms.findOne({ id: input.id, company_id: companyId })
      if (!before) throw termNotFound(input.id)
      await assertTermName(companyId, input.name, input.id)
      const beforeLines = await deps.f.paymentTermLines.find({ term_id: input.id })
      const patch = {
        name: input.name,
        is_active: input.isActive === undefined ? before.is_active : input.isActive ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.f.paymentTerms.updateVersioned(
        { id: input.id, company_id: companyId },
        input.version,
        patch
      )
      await writeLines(input.id, termLines(input), ctx)
      const summaryBefore = paymentTermSummary([...beforeLines].sort((a, b) => a.sequence - b.sequence).map(toLine))
      const summaryAfter = paymentTermSummary(termLines(input))
      ctx.audit.resource('payment-term', input.id, {
        ...auditDiff(before, { ...before, ...patch }, ['name', 'is_active']),
        ...(summaryBefore !== summaryAfter ? { lines: { before: summaryBefore, after: summaryAfter } } : {}),
      })
      return toTermDto({ ...before, ...patch, version }, await deps.f.paymentTermLines.find({ term_id: input.id }))
    },
  }

  return [
    updateCurrency,
    setRate,
    deleteManualRate,
    setWithholdingLimit,
    importRates,
    requestImport,
    createTax,
    updateTax,
    changeRate,
    createTerm,
    updateTerm,
  ]
}

/** Ödeme koşulu girdisi: `lines` dizisi (percent "50" veya "33,33", days, dayOfMonth). Yüzde 2 ondalığa normalize edilir. */
function readTermInput(r: InputReader, input: unknown): PaymentTermInput {
  const name = r.text('name', { required: true, max: 100 }) ?? ''
  const isActive = r.bool('isActive')
  const raw = (input as { lines?: unknown } | null)?.lines
  const items = Array.isArray(raw) ? raw : []
  if (items.length === 0) r.issues.push({ path: 'lines', message: __('en az bir satır olmalı') })
  const lines: Array<{ percent: string; days: number; dayOfMonth: number }> = []
  for (const [i, item] of items.entries()) {
    const lr = new InputReader(item)
    const percent = lr.text('percent', {
      required: true,
      pattern: PERCENT,
      patternMessage: __('yüzde olmalı (ör. 50 veya 33,33)'),
    })
    const days = lr.int('days', { min: 0, max: 3650 }) ?? 0
    const dayOfMonth = lr.int('dayOfMonth', { min: 0, max: 31 }) ?? 0
    r.absorb(`lines[${i}]`, lr)
    if (percent && PERCENT.test(percent)) {
      lines.push({ percent: formatAmount(parseAmount(percent.replace(',', '.'), 2), 2), days, dayOfMonth })
    }
  }
  return { name, lines, ...(isActive !== undefined ? { isActive } : {}) }
}

const PERCENT = /^\d{1,3}([.,]\d{1,2})?$/

function termLines(input: PaymentTermInput): PaymentTermLine[] {
  return input.lines.map((l) => ({ percent: parseAmount(l.percent, 2), days: l.days, dayOfMonth: l.dayOfMonth ?? 0 }))
}

// --- Arka plan işleri ---------------------------------------------------------------------

/** Belirli bir günün (verilmezse bugünün) TCMB bültenini alır. */
export const ImportTcmbRatesJob = defineJob<{ date?: string }>('base.import-tcmb-rates')
/** Zamanlanmış günlük alım (payload yok). */
export const DailyTcmbRatesJob = defineJob<void>('base.daily-tcmb-rates')

async function runImport(source: RateSource, date: string | undefined, ctx: Pick<JobContext, 'commands'>) {
  const bulletin = await source.fetchBulletin(date)
  // Hafta sonu ve tatilde bülten yoktur; son iş gününün kuru geçerli kalır (iş kuralı 4).
  if (!bulletin) return
  await ctx.commands.dispatch(ImportCurrencyRates, { date: bulletin.date, rates: bulletin.rates })
}

export function financeJobs(source: RateSource): {
  jobs: [JobRegistration<{ date?: string }>, JobRegistration<void>]
  schedule: (cron: string) => ScheduleRegistration
} {
  return {
    jobs: [
      {
        job: ImportTcmbRatesJob,
        validate(payload) {
          const date = (payload as { date?: unknown } | null)?.date
          if (date !== undefined && (typeof date !== 'string' || !DATE.test(date)))
            throw new ValidationError(__('Geçersiz tarih'))
          return date ? { date } : {}
        },
        maxAttempts: 4,
        handle: (payload, ctx) => runImport(source, payload.date, ctx),
      },
      {
        job: DailyTcmbRatesJob,
        maxAttempts: 4,
        handle: (_payload, ctx) => runImport(source, undefined, ctx),
      },
    ],
    schedule: (cron) => ({ name: 'base.daily-tcmb-rates', job: DailyTcmbRatesJob, cron, perCompany: false }),
  }
}
