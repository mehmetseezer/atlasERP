import { __, translated } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ChangeTaxRate,
  CreatePaymentTerm,
  CreateTax,
  DeleteManualCurrencyRate,
  GetPaymentTerm,
  GetTax,
  ListCurrencies,
  ListCurrencyRates,
  ListIncoterms,
  ListPaymentTerms,
  ListTaxCodes,
  ListTaxes,
  ListTaxExemptions,
  ListCurrencyRateHistory,
  ComputePaymentSchedule,
  ListWithholdingLimits,
  ListWithholdingTypes,
  SetWithholdingLimit,
  RequestCurrencyRateImport,
  SetCurrencyRate,
  UpdateCurrency,
  UpdatePaymentTerm,
  UpdateTax,
  type CurrencyDto,
  type CurrencyRateDto,
  type PaymentTermDto,
  type RateType,
  type TaxDto,
  type TaxScope,
  type TaxType,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const CURRENCY_MANAGE = 'base.currency.manage'
const TAX_MANAGE = 'base.tax.manage'
const MASTER_MANAGE = 'base.master-data.manage'
const saved = (ctx: HttpRequestContext, message: string) => (ctx.query.saved === '1' ? { saved: message } : {})
const active = (ctx: HttpRequestContext) => ctx.body.isActive === 'true'
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

export const RATE_TYPE_LABELS: Record<RateType, string> = translated({
  buying: 'Döviz alış',
  selling: 'Döviz satış',
  effective_buying: 'Efektif alış',
  effective_selling: 'Efektif satış',
})

export const TAX_TYPE_LABELS: Record<TaxType, string> = translated({
  vat: 'KDV',
  withholding_vat: 'KDV tevkifatı',
  special_consumption: 'ÖTV',
  stamp: 'Damga vergisi',
  income_withholding: 'Stopaj',
  communication: 'ÖİV',
  accommodation: 'Konaklama vergisi',
})

const SCOPE_LABELS: Record<TaxScope, string> = translated({ sale: 'Satış', purchase: 'Alış', both: 'Satış ve alış' })

/** Kur ekranında 6 ondalık yerine 4 ondalık gösterilir (TCMB biçimi); JPY gibi küçük kurlar 6. */
/** 100000.00 → 100.000,00 */
const formatTl = (amount: string) => {
  const [int = '0', frac = '00'] = amount.split('.')
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac.padEnd(2, '0')}`
}

const shortRate = (rate: string) => (rate.startsWith('0.') ? rate : rate.replace(/(\.\d{4})\d+$/, '$1'))

// --- Para birimleri -------------------------------------------------------------------------

export async function currencies(ctx: HttpRequestContext): Promise<HttpResponse> {
  const all = ctx.query.tab === 'all'
  const [list, rates] = await Promise.all([
    ctx.queries.ask(ListCurrencies, { includeInactive: all }),
    ctx.queries.ask(ListCurrencyRates, {}),
  ])
  const rateOf = (code: string, type: RateType) => rates.find((r) => r.currencyCode === code && r.type === type)
  return respond.view('base::finance/currencies/index', {
    tab: all ? 'all' : 'active',
    currencies: list.map((c) => ({
      ...c,
      buying: rateOf(c.code, 'buying'),
      selling: rateOf(c.code, 'selling'),
    })),
    rateDate: rates[0]?.date ?? '',
    shortRate,
    canManage: await ctx.can(CURRENCY_MANAGE),
    links: {
      active: ctx.url('currencies.index'),
      all: `${ctx.url('currencies.index')}?tab=all`,
      rates: ctx.url('currency-rates.index'),
      show: (code: string) => ctx.url('currencies.show', { code }),
    },
  })
}

async function findCurrency(ctx: HttpRequestContext, code: string): Promise<CurrencyDto | undefined> {
  return (await ctx.queries.ask(ListCurrencies, { includeInactive: true })).find((c) => c.code === code)
}

async function currencyForm(
  ctx: HttpRequestContext,
  currency: CurrencyDto,
  values: Record<string, unknown>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const history =
    currency.code === 'TRY'
      ? []
      : (await ctx.queries.ask(ListCurrencyRates, { currencyCode: currency.code })).filter(
          (r) => r.type === 'buying' || r.type === 'selling'
        )
  // Bilgi paneli: son 10 günün döviz alış/satış kuru, günlük değişimle birlikte.
  const [buying, selling] =
    currency.code === 'TRY'
      ? [[], []]
      : await Promise.all([
          ctx.queries.ask(ListCurrencyRateHistory, { currencyCode: currency.code, type: 'buying', limit: 10 }),
          ctx.queries.ask(ListCurrencyRateHistory, { currencyCode: currency.code, type: 'selling', limit: 10 }),
        ])
  const sellingByDate = new Map(selling.map((r) => [r.date, r]))
  const days = buying.map((r, i) => {
    const prev = buying[i + 1]
    const change = prev ? (Number(r.rate) - Number(prev.rate)) / Number(prev.rate) : 0
    return {
      date: r.date,
      buying: shortRate(r.rate),
      selling: sellingByDate.has(r.date) ? shortRate(sellingByDate.get(r.date)!.rate) : '–',
      manual: r.source === 'manual',
      change: prev
        ? `${change >= 0 ? '+' : '−'}%${Math.abs(change * 100)
            .toFixed(2)
            .replace('.', ',')}`
        : '',
      tone: !prev || change === 0 ? '' : change > 0 ? 'up' : 'down',
    }
  })
  return respond.view(
    'base::finance/currencies/form',
    {
      currency,
      values,
      ...extra,
      latest: history,
      days,
      shortRate,
      rateTypeLabels: RATE_TYPE_LABELS,
      canManage: await ctx.can(CURRENCY_MANAGE),
      links: {
        index: ctx.url('currencies.index'),
        action: ctx.url('currencies.update', { code: currency.code }),
        rates: ctx.url('currency-rates.index'),
      },
    },
    status
  )
}

export async function currencyShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const currency = await findCurrency(ctx, ctx.params.code!)
  if (!currency) return respond.redirect(ctx.url('currencies.index'))
  return currencyForm(ctx, currency, { ...currency }, saved(ctx, __('Para birimi kaydedildi.')))
}

export async function currencyUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const code = ctx.params.code!
  const values = { name: str(ctx.body.name), symbol: str(ctx.body.symbol), isActive: active(ctx) }
  try {
    await ctx.commands.dispatch(UpdateCurrency, { code, version: Number(ctx.body.version), ...values })
    return respond.redirect(`${ctx.url('currencies.show', { code })}?saved=1`)
  } catch (error) {
    const currency = await findCurrency(ctx, code)
    if (!currency) return respond.redirect(ctx.url('currencies.index'))
    return currencyForm(ctx, currency, values, { failure: formFailure(error) }, 422)
  }
}

// --- Döviz kurları --------------------------------------------------------------------------

async function ratesView(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; message?: string; values?: Record<string, unknown> } = {},
  status?: number
): Promise<HttpResponse> {
  const requested = /^\d{4}-\d{2}-\d{2}$/.test(String(ctx.query.date ?? '')) ? String(ctx.query.date) : ''
  const [rates, currencies] = await Promise.all([
    ctx.queries.ask(ListCurrencyRates, requested ? { date: requested } : {}),
    ctx.queries.ask(ListCurrencies, {}),
  ])
  const names = new Map(currencies.map((c) => [c.code, c.name]))
  const rows = new Map<string, { code: string; name: string; rates: Partial<Record<RateType, CurrencyRateDto>> }>()
  for (const r of rates) {
    const row = rows.get(r.currencyCode) ?? {
      code: r.currencyCode,
      name: names.get(r.currencyCode) ?? r.currencyCode,
      rates: {},
    }
    row.rates[r.type] = r
    rows.set(r.currencyCode, row)
  }
  const order = ['USD', 'EUR', 'GBP']
  const sorted = [...rows.values()].sort(
    (a, b) => (order.indexOf(a.code) + 1 || 99) - (order.indexOf(b.code) + 1 || 99) || a.code.localeCompare(b.code)
  )
  const bulletin = rates.reduce((max, r) => (r.date > max ? r.date : max), '')
  return respond.view(
    'base::finance/currency-rates/index',
    {
      date: requested || bulletin || today(),
      bulletin,
      rows: sorted,
      manualRows: rates.filter((r) => r.source === 'manual'),
      types: Object.keys(RATE_TYPE_LABELS) as RateType[],
      rateTypeLabels: RATE_TYPE_LABELS,
      shortRate,
      currencyOptions: currencies
        .filter((c) => c.code !== 'TRY')
        .map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })),
      typeOptions: Object.entries(RATE_TYPE_LABELS).map(([value, label]) => ({ value, label })),
      values: extra.values ?? { date: requested || today(), type: 'buying' },
      ...extra,
      canManage: await ctx.can(CURRENCY_MANAGE),
      links: {
        index: ctx.url('currency-rates.index'),
        import: ctx.url('currency-rates.import'),
        manual: ctx.url('currency-rates.manual'),
        remove: ctx.url('currency-rates.remove'),
        currencies: ctx.url('currencies.index'),
      },
    },
    status
  )
}

export async function rates(ctx: HttpRequestContext): Promise<HttpResponse> {
  const messages: Record<string, string> = {
    queued: __('TCMB kurlarını alma işi başlatıldı. Kurlar birkaç saniye içinde görünür; sayfayı yenileyin.'),
    manual: __('Elle girilen kur kaydedildi.'),
    removed: __('Elle girilen kur silindi; TCMB kuru geçerli.'),
  }
  const message = messages[String(ctx.query.done ?? '')]
  return ratesView(ctx, message ? { message } : {})
}

export async function ratesImport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const date = str(ctx.body.date)
  await ctx.commands.dispatch(RequestCurrencyRateImport, date && date !== today() ? { date } : {})
  return respond.redirect(`${ctx.url('currency-rates.index')}?done=queued${date ? `&date=${date}` : ''}`)
}

export async function ratesManual(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    currencyCode: str(ctx.body.currencyCode),
    date: str(ctx.body.date),
    type: str(ctx.body.type),
    rate: str(ctx.body.rate),
  }
  try {
    await ctx.commands.dispatch(SetCurrencyRate, { ...values, type: values.type as RateType })
    return respond.redirect(`${ctx.url('currency-rates.index')}?done=manual&date=${values.date}`)
  } catch (error) {
    return ratesView(ctx, { failure: formFailure(error), values }, 422)
  }
}

export async function ratesRemove(ctx: HttpRequestContext): Promise<HttpResponse> {
  const input = {
    currencyCode: str(ctx.body.currencyCode),
    date: str(ctx.body.date),
    type: str(ctx.body.type) as RateType,
  }
  await ctx.commands.dispatch(DeleteManualCurrencyRate, input)
  return respond.redirect(`${ctx.url('currency-rates.index')}?done=removed&date=${input.date}`)
}

// --- Vergiler -------------------------------------------------------------------------------

/**
 * Oran metni: "20", "%20", "6,7" yüzde; "5/10" kesir. Yüzde paydası ondalık basamağa göre
 * büyür (6,7 → 67/1000). Geçersizse undefined.
 */
export function parseRateText(text: string): { numerator: number; denominator: number } | undefined {
  const t = text.replace(/\s+/g, '').replace(/^%/, '').replace(',', '.')
  const fraction = /^(\d{1,6})\/(\d{1,6})$/.exec(t)
  if (fraction) return { numerator: Number(fraction[1]), denominator: Number(fraction[2]) }
  const percent = /^(\d{1,3})(?:\.(\d{1,4}))?$/.exec(t)
  if (!percent) return undefined
  const decimals = percent[2] ?? ''
  return { numerator: Number(percent[1] + decimals), denominator: 100 * 10 ** decimals.length }
}

const rateField = (text: string) => {
  const rate = parseRateText(text)
  // Geçersiz metin komuta 0/0 olarak gider; doğrulama alanı "rateNumerator" üzerinden işaretler.
  return rate
    ? { rateNumerator: rate.numerator, rateDenominator: rate.denominator }
    : { rateNumerator: -1, rateDenominator: 0 }
}

/** Komut hatalarını formdaki "rate" alanına taşır. */
function withRateField(failure: FormFailure): FormFailure {
  const fields = { ...failure.fields }
  const rateError = fields.rateNumerator ?? fields.rateDenominator
  if (rateError) fields.rate = rateError
  return { ...failure, fields }
}

export const taxes = (ctx: HttpRequestContext) => taxesPage(ctx, {})

export async function withholdingLimitSet(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { validFrom: str(ctx.body.validFrom), amount: str(ctx.body.amount) }
  try {
    await ctx.commands.dispatch(SetWithholdingLimit, values)
    return respond.redirect(`${ctx.url('taxes.index')}?tab=withholding&saved=1`)
  } catch (error) {
    return taxesPage(ctx, { failure: formFailure(error), limitValues: values, tab: 'withholding' }, 422)
  }
}

async function taxesPage(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; limitValues?: Record<string, string>; tab?: string },
  status?: number
): Promise<HttpResponse> {
  const asked = extra.tab ?? String(ctx.query.tab)
  const tab = ['withholding', 'exemptions', 'codes'].includes(asked) ? asked : 'taxes'
  const [list, withholding, exemptions, codes, limits] = await Promise.all([
    tab === 'taxes' ? ctx.queries.ask(ListTaxes, { includeInactive: true }) : Promise.resolve([]),
    tab === 'withholding' ? ctx.queries.ask(ListWithholdingTypes, {}) : Promise.resolve([]),
    tab === 'exemptions' ? ctx.queries.ask(ListTaxExemptions, {}) : Promise.resolve([]),
    tab === 'codes' ? ctx.queries.ask(ListTaxCodes, {}) : Promise.resolve([]),
    tab === 'withholding' ? ctx.queries.ask(ListWithholdingLimits, {}) : Promise.resolve([]),
  ])
  const base = ctx.url('taxes.index')
  return respond.view(
    'base::finance/taxes/index',
    {
      tab,
      taxes: list,
      withholding,
      exemptions,
      codes,
      limits,
      // Sınır her yıl değişir: bu yıl için kayıt girilmemişse uyarı çıkar.
      limitMissing: tab === 'withholding' && !limits.some((l) => l.validFrom.slice(0, 4) === today().slice(0, 4)),
      limitValues: extra.limitValues ?? { validFrom: '', amount: '' },
      saved: tab === 'withholding' && ctx.query.saved === '1' ? __('Tevkifat sınırı kaydedildi.') : '',
      failure: extra.failure,
      today: today(),
      typeLabels: TAX_TYPE_LABELS,
      scopeLabels: SCOPE_LABELS,
      exemptionTypeLabels: {
        vat_partial: __('KDV kısmi istisna'),
        vat_full: __('KDV tam istisna'),
        vat_other: __('Diğer işlem türü'),
        excise: __('ÖTV istisna'),
        accommodation: __('Konaklama vergisi istisna'),
        special_base: __('Özel matrah'),
        export_registered: __('İhraç kayıtlı satış'),
      },
      canManage: await ctx.can(TAX_MANAGE),
      links: {
        taxes: base,
        withholding: `${base}?tab=withholding`,
        exemptions: `${base}?tab=exemptions`,
        codes: `${base}?tab=codes`,
        create: ctx.url('taxes.new'),
        limit: ctx.url('taxes.withholding-limit'),
        show: (id: string) => ctx.url('taxes.show', { id }),
      },
    },
    status
  )
}

async function taxForm(
  ctx: HttpRequestContext,
  data: { tax?: TaxDto; values: Record<string, unknown>; rateValues?: Record<string, unknown> },
  extra: { failure?: FormFailure; rateFailure?: FormFailure; saved?: string; canManage: boolean },
  status?: number
): Promise<HttpResponse> {
  const [codes, exemptions, withholding, replacement] = await Promise.all([
    ctx.queries.ask(ListTaxCodes, {}),
    ctx.queries.ask(ListTaxExemptions, {}),
    ctx.queries.ask(ListWithholdingTypes, {}),
    data.tax?.replacedById
      ? ctx.queries.ask(GetTax, { id: data.tax.replacedById }).catch(() => undefined)
      : Promise.resolve(undefined),
  ])
  const action = data.tax ? ctx.url('taxes.update', { id: data.tax.id }) : ctx.url('taxes.store')
  // Bilgi paneli: oran zinciri (aynı verginin önceki ve sonraki oranları) ve seçili kodların adları.
  let chain: TaxDto[] = []
  if (data.tax) {
    const all = await ctx.queries.ask(ListTaxes, { type: data.tax.type, includeInactive: true })
    const byId = new Map(all.map((t) => [t.id, t]))
    const byReplacement = new Map(all.filter((t) => t.replacedById).map((t) => [t.replacedById, t]))
    let first: TaxDto = data.tax
    while (byReplacement.has(first.id) && chain.length < 50) {
      first = byReplacement.get(first.id)!
      chain.push(first)
    }
    chain = [first]
    let next = first.replacedById ? byId.get(first.replacedById) : undefined
    while (next && chain.length < 50) {
      chain.push(next)
      next = next.replacedById ? byId.get(next.replacedById) : undefined
    }
    chain.reverse()
  }
  const tax = data.tax
  const codeInfo = tax
    ? {
        gib: codes.find((c) => c.code === tax.gibCode),
        exemption: exemptions.find((e) => e.code === tax.exemptionCode),
        withholding: withholding.find((w) => w.code === tax.withholdingCode),
      }
    : undefined
  return respond.view(
    'base::finance/taxes/form',
    {
      ...data,
      ...extra,
      rateValues: data.rateValues ?? { validFrom: '', rate: '', name: '' },
      replacement,
      chain,
      codeInfo,
      scopeLabels: SCOPE_LABELS,
      typeLabels: TAX_TYPE_LABELS,
      typeOptions: Object.entries(TAX_TYPE_LABELS).map(([value, label]) => ({ value, label })),
      scopeOptions: Object.entries(SCOPE_LABELS).map(([value, label]) => ({ value, label })),
      gibOptions: codes.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })),
      exemptionOptions: exemptions.map((e) => ({ value: e.code, label: `${e.code} · ${e.name}` })),
      withholdingOptions: withholding.map((w) => ({
        value: w.code,
        label: `${w.code} · ${w.name} (${w.rate.numerator}/${w.rate.denominator})`,
      })),
      links: {
        index: ctx.url('taxes.index'),
        action,
        rate: data.tax ? ctx.url('taxes.rate', { id: data.tax.id }) : '',
        show: (id: string) => ctx.url('taxes.show', { id }),
      },
    },
    status
  )
}

const taxValues = (ctx: HttpRequestContext) => ({
  type: str(ctx.body.type),
  name: str(ctx.body.name),
  rate: str(ctx.body.rate),
  scope: str(ctx.body.scope),
  gibCode: str(ctx.body.gibCode),
  exemptionCode: str(ctx.body.exemptionCode),
  withholdingCode: str(ctx.body.withholdingCode),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
})

export async function taxCreate(ctx: HttpRequestContext): Promise<HttpResponse> {
  return taxForm(
    ctx,
    { values: { type: 'vat', scope: 'both', validFrom: today(), gibCode: '0015' } },
    { canManage: true }
  )
}

export async function taxStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = taxValues(ctx)
  try {
    const tax = await ctx.commands.dispatch(CreateTax, {
      type: values.type as TaxType,
      name: values.name,
      ...rateField(values.rate),
      scope: values.scope as TaxScope,
      ...(values.gibCode ? { gibCode: values.gibCode } : {}),
      ...(values.exemptionCode ? { exemptionCode: values.exemptionCode } : {}),
      ...(values.withholdingCode ? { withholdingCode: values.withholdingCode } : {}),
      validFrom: values.validFrom,
      ...(values.validTo ? { validTo: values.validTo } : {}),
    })
    return respond.redirect(`${ctx.url('taxes.show', { id: tax.id })}?saved=1`)
  } catch (error) {
    return taxForm(ctx, { values }, { failure: withRateField(formFailure(error)), canManage: true }, 422)
  }
}

export async function taxShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tax = await ctx.queries.ask(GetTax, { id: ctx.params.id! }).catch(() => undefined)
  if (!tax) return respond.redirect(ctx.url('taxes.index'))
  const message =
    ctx.query.saved === 'rate'
      ? { saved: __('Yeni oran kaydedildi; önceki kaydın geçerliliği bir gün önce bitti.') }
      : saved(ctx, __('Vergi kaydedildi.'))
  return taxForm(
    ctx,
    { tax, values: { ...tax, rate: tax.rateText } },
    { canManage: await ctx.can(TAX_MANAGE), ...message }
  )
}

export async function taxUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const values = { ...taxValues(ctx), isActive: active(ctx) }
  try {
    await ctx.commands.dispatch(UpdateTax, {
      id,
      version: Number(ctx.body.version),
      name: values.name,
      scope: values.scope as TaxScope,
      gibCode: values.gibCode,
      exemptionCode: values.exemptionCode,
      withholdingCode: values.withholdingCode,
      validTo: values.validTo,
      isActive: values.isActive,
    })
    return respond.redirect(`${ctx.url('taxes.show', { id })}?saved=1`)
  } catch (error) {
    const tax = await ctx.queries.ask(GetTax, { id }).catch(() => undefined)
    if (!tax) return respond.redirect(ctx.url('taxes.index'))
    return taxForm(
      ctx,
      { tax, values: { ...values, type: tax.type, rate: tax.rateText, validFrom: tax.validFrom } },
      { failure: formFailure(error), canManage: true },
      422
    )
  }
}

export async function taxRate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const rateValues = { rate: str(ctx.body.rate), validFrom: str(ctx.body.validFrom), name: str(ctx.body.name) }
  try {
    const next = await ctx.commands.dispatch(ChangeTaxRate, {
      id,
      version: Number(ctx.body.version),
      ...rateField(rateValues.rate),
      validFrom: rateValues.validFrom,
      ...(rateValues.name ? { name: rateValues.name } : {}),
    })
    return respond.redirect(`${ctx.url('taxes.show', { id: next.id })}?saved=rate`)
  } catch (error) {
    const tax = await ctx.queries.ask(GetTax, { id }).catch(() => undefined)
    if (!tax) return respond.redirect(ctx.url('taxes.index'))
    return taxForm(
      ctx,
      { tax, values: { ...tax, rate: tax.rateText }, rateValues },
      { rateFailure: withRateField(formFailure(error)), canManage: true },
      422
    )
  }
}

// --- Ödeme koşulları ------------------------------------------------------------------------

export const TERM_LINE_SLOTS = 6

export async function paymentTerms(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('base::finance/payment-terms/index', {
    terms: await ctx.queries.ask(ListPaymentTerms, { includeInactive: true }),
    canManage: await ctx.can(MASTER_MANAGE),
    links: { create: ctx.url('payment-terms.new'), show: (id: string) => ctx.url('payment-terms.show', { id }) },
  })
}

type LineValues = Array<{ percent: string; days: string; dayOfMonth: string }>

function slots(lines: LineValues): LineValues {
  const out = lines.slice(0, TERM_LINE_SLOTS)
  while (out.length < TERM_LINE_SLOTS) out.push({ percent: '', days: '', dayOfMonth: '' })
  return out
}

/** Formdaki satırlar: lines[0][percent], lines[0][days]… Boş satırlar atlanır. */
function lineValues(ctx: HttpRequestContext): LineValues {
  const raw = ctx.body.lines
  const items: unknown[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : []
  return items.map((item) => {
    const v = (item ?? {}) as Record<string, unknown>
    return { percent: str(v.percent), days: str(v.days), dayOfMonth: str(v.dayOfMonth) }
  })
}

async function termForm(
  ctx: HttpRequestContext,
  data: { term?: PaymentTermDto; name: string; isActive?: boolean; lines: LineValues },
  extra: { failure?: FormFailure; saved?: string; canManage: boolean },
  status?: number
): Promise<HttpResponse> {
  const action = data.term ? ctx.url('payment-terms.update', { id: data.term.id }) : ctx.url('payment-terms.store')
  // Bilgi paneli: bugünkü 100.000,00 TL'lik bir belgenin vade planı.
  const today = localDate(new Date())
  const schedule = data.term
    ? await ctx.queries
        .ask(ComputePaymentSchedule, { termId: data.term.id, date: today, amount: '100000.00', currency: 'TRY' })
        .catch(() => [])
    : []
  return respond.view(
    'base::finance/payment-terms/form',
    {
      term: data.term,
      values: { name: data.name, isActive: data.isActive ?? true },
      lines: slots(data.lines),
      ...extra,
      today,
      schedule: schedule.map((r) => ({ ...r, amount: formatTl(r.amount) })),
      links: { index: ctx.url('payment-terms.index'), action },
    },
    status
  )
}

const toCommandLines = (lines: LineValues) =>
  lines
    .filter((l) => l.percent !== '' || l.days !== '')
    .map((l) => ({
      percent: l.percent,
      days: l.days === '' ? 0 : Number(l.days),
      dayOfMonth: l.dayOfMonth === '' ? 0 : Number(l.dayOfMonth),
    }))

export async function paymentTermCreate(ctx: HttpRequestContext): Promise<HttpResponse> {
  return termForm(ctx, { name: '', lines: [{ percent: '100', days: '30', dayOfMonth: '' }] }, { canManage: true })
}

export async function paymentTermStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const name = str(ctx.body.name)
  const lines = lineValues(ctx)
  try {
    const term = await ctx.commands.dispatch(CreatePaymentTerm, { name, lines: toCommandLines(lines) })
    return respond.redirect(`${ctx.url('payment-terms.show', { id: term.id })}?saved=1`)
  } catch (error) {
    return termForm(ctx, { name, lines }, { failure: formFailure(error), canManage: true }, 422)
  }
}

export async function paymentTermShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const term = await ctx.queries.ask(GetPaymentTerm, { id: ctx.params.id! }).catch(() => undefined)
  if (!term) return respond.redirect(ctx.url('payment-terms.index'))
  const lines = term.lines.map((l) => ({
    percent: l.percent.replace(/\.00$/, '').replace('.', ','),
    days: String(l.days),
    dayOfMonth: l.dayOfMonth ? String(l.dayOfMonth) : '',
  }))
  return termForm(
    ctx,
    { term, name: term.name, isActive: term.isActive, lines },
    { canManage: await ctx.can(MASTER_MANAGE), ...saved(ctx, __('Ödeme koşulu kaydedildi.')) }
  )
}

export async function paymentTermUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const name = str(ctx.body.name)
  const isActive = active(ctx)
  const lines = lineValues(ctx)
  try {
    await ctx.commands.dispatch(UpdatePaymentTerm, {
      id,
      version: Number(ctx.body.version),
      name,
      isActive,
      lines: toCommandLines(lines),
    })
    return respond.redirect(`${ctx.url('payment-terms.show', { id })}?saved=1`)
  } catch (error) {
    const term = await ctx.queries.ask(GetPaymentTerm, { id }).catch(() => undefined)
    if (!term) return respond.redirect(ctx.url('payment-terms.index'))
    return termForm(ctx, { term, name, isActive, lines }, { failure: formFailure(error), canManage: true }, 422)
  }
}

// --- Teslim koşulları -----------------------------------------------------------------------

export async function incoterms(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('base::finance/incoterms', { incoterms: await ctx.queries.ask(ListIncoterms, {}) })
}
