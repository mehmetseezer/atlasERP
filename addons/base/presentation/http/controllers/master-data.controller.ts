import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateBank,
  CreateTaxOffice,
  CreateUom,
  ListBanks,
  ListCities,
  ListCountries,
  ListDistricts,
  ListTaxOffices,
  ListUomCategories,
  ListUoms,
  UpdateBank,
  UpdateTaxOffice,
  UpdateUom,
  type BankDto,
  type TaxOfficeDto,
  type UomDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const MANAGE = 'base.master-data.manage'
const saved = (ctx: HttpRequestContext, message: string) => (ctx.query.saved === '1' ? { saved: message } : {})
const active = (ctx: HttpRequestContext) => ctx.body.isActive === 'true'

// --- Ülkeler ve iller --------------------------------------------------------------------

export async function geo(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tab = ctx.query.tab === 'countries' ? 'countries' : 'cities'
  const [cities, countries] = await Promise.all([
    ctx.queries.ask(ListCities, {}),
    tab === 'countries' ? ctx.queries.ask(ListCountries, {}) : Promise.resolve([]),
  ])
  return respond.view('base::master-data/geo', {
    tab,
    cities,
    countries,
    links: {
      cities: ctx.url('geo.index'),
      countries: `${ctx.url('geo.index')}?tab=countries`,
      city: (code: string) => ctx.url('geo.city', { code }),
    },
  })
}

export async function city(ctx: HttpRequestContext): Promise<HttpResponse> {
  const code = ctx.params.code!
  const cities = await ctx.queries.ask(ListCities, {})
  const current = cities.find((c) => c.code === code)
  if (!current) return respond.redirect(ctx.url('geo.index'))
  const [districts, taxOffices] = await Promise.all([
    ctx.queries.ask(ListDistricts, { cityCode: code }),
    ctx.queries.ask(ListTaxOffices, { cityCode: code }),
  ])
  return respond.view('base::master-data/city', {
    city: current,
    districts,
    taxOffices,
    links: { index: ctx.url('geo.index'), taxOffice: (id: string) => ctx.url('tax-offices.show', { id }) },
  })
}

// --- Vergi daireleri ---------------------------------------------------------------------

export async function taxOffices(ctx: HttpRequestContext): Promise<HttpResponse> {
  const cityCode = str(ctx.query.city)
  const [offices, cities] = await Promise.all([
    ctx.queries.ask(ListTaxOffices, { includeInactive: true, ...(cityCode ? { cityCode } : {}) }),
    ctx.queries.ask(ListCities, {}),
  ])
  return respond.view('base::master-data/tax-offices/index', {
    offices,
    cities,
    cityCode,
    canManage: await ctx.can(MANAGE),
    links: {
      index: ctx.url('tax-offices.index'),
      create: ctx.url('tax-offices.new'),
      show: (id: string) => ctx.url('tax-offices.show', { id }),
    },
  })
}

async function taxOfficeForm(
  ctx: HttpRequestContext,
  data: { office?: TaxOfficeDto; values: Record<string, unknown> },
  extra: { failure?: FormFailure; saved?: string; canManage: boolean },
  status?: number
): Promise<HttpResponse> {
  const action = data.office ? ctx.url('tax-offices.update', { id: data.office.id }) : ctx.url('tax-offices.store')
  const [cities, sameCity] = await Promise.all([
    ctx.queries.ask(ListCities, {}),
    data.office?.cityCode
      ? ctx.queries.ask(ListTaxOffices, { cityCode: data.office.cityCode, includeInactive: true })
      : Promise.resolve([]),
  ])
  return respond.view(
    'base::master-data/tax-offices/form',
    {
      ...data,
      sameCity: sameCity.filter((o) => o.id !== data.office?.id),
      ...extra,
      cityOptions: cities.map((c) => ({ value: c.code, label: `${c.plateCode} · ${c.name}` })),
      links: { index: ctx.url('tax-offices.index'), action },
    },
    status
  )
}

const taxOfficeValues = (ctx: HttpRequestContext) => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  cityCode: str(ctx.body.cityCode),
})

async function findTaxOffice(ctx: HttpRequestContext, id: string): Promise<TaxOfficeDto | undefined> {
  return (await ctx.queries.ask(ListTaxOffices, { includeInactive: true })).find((t) => t.id === id)
}

export async function taxOfficeCreate(ctx: HttpRequestContext): Promise<HttpResponse> {
  return taxOfficeForm(ctx, { values: { cityCode: str(ctx.query.city) } }, { canManage: true })
}

export async function taxOfficeStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = taxOfficeValues(ctx)
  try {
    const office = await ctx.commands.dispatch(CreateTaxOffice, values)
    return respond.redirect(`${ctx.url('tax-offices.show', { id: office.id })}?saved=1`)
  } catch (error) {
    return taxOfficeForm(ctx, { values }, { failure: formFailure(error), canManage: true }, 422)
  }
}

export async function taxOfficeShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const office = await findTaxOffice(ctx, ctx.params.id!)
  if (!office) return respond.redirect(ctx.url('tax-offices.index'))
  return taxOfficeForm(
    ctx,
    { office, values: { ...office, isActive: office.isActive } },
    { canManage: await ctx.can(MANAGE), ...saved(ctx, __('Vergi dairesi kaydedildi.')) }
  )
}

export async function taxOfficeUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const values = { ...taxOfficeValues(ctx), isActive: active(ctx) }
  try {
    await ctx.commands.dispatch(UpdateTaxOffice, { ...values, id, version: Number(ctx.body.version) })
    return respond.redirect(`${ctx.url('tax-offices.show', { id })}?saved=1`)
  } catch (error) {
    const office = await findTaxOffice(ctx, id)
    return taxOfficeForm(
      ctx,
      { ...(office ? { office } : {}), values },
      { failure: formFailure(error), canManage: true },
      422
    )
  }
}

// --- Bankalar ----------------------------------------------------------------------------

export async function banks(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('base::master-data/banks/index', {
    banks: await ctx.queries.ask(ListBanks, { includeInactive: true }),
    canManage: await ctx.can(MANAGE),
    links: { create: ctx.url('banks.new'), show: (id: string) => ctx.url('banks.show', { id }) },
  })
}

function bankForm(
  ctx: HttpRequestContext,
  data: { bank?: BankDto; values: Record<string, unknown> },
  extra: { failure?: FormFailure; saved?: string; canManage: boolean },
  status?: number
): HttpResponse {
  const action = data.bank ? ctx.url('banks.update', { id: data.bank.id }) : ctx.url('banks.store')
  return respond.view(
    'base::master-data/banks/form',
    { ...data, ...extra, links: { index: ctx.url('banks.index'), action } },
    status
  )
}

const bankValues = (ctx: HttpRequestContext) => ({
  eftCode: str(ctx.body.eftCode),
  name: str(ctx.body.name),
  swift: str(ctx.body.swift),
})

async function findBank(ctx: HttpRequestContext, id: string): Promise<BankDto | undefined> {
  return (await ctx.queries.ask(ListBanks, { includeInactive: true })).find((b) => b.id === id)
}

export async function bankCreate(ctx: HttpRequestContext): Promise<HttpResponse> {
  return bankForm(ctx, { values: {} }, { canManage: true })
}

export async function bankStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = bankValues(ctx)
  try {
    const bank = await ctx.commands.dispatch(CreateBank, values)
    return respond.redirect(`${ctx.url('banks.show', { id: bank.id })}?saved=1`)
  } catch (error) {
    return bankForm(ctx, { values }, { failure: formFailure(error), canManage: true }, 422)
  }
}

export async function bankShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const bank = await findBank(ctx, ctx.params.id!)
  if (!bank) return respond.redirect(ctx.url('banks.index'))
  return bankForm(
    ctx,
    { bank, values: { ...bank } },
    { canManage: await ctx.can(MANAGE), ...saved(ctx, __('Banka kaydedildi.')) }
  )
}

export async function bankUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const values = { ...bankValues(ctx), isActive: active(ctx) }
  try {
    await ctx.commands.dispatch(UpdateBank, { ...values, id, version: Number(ctx.body.version) })
    return respond.redirect(`${ctx.url('banks.show', { id })}?saved=1`)
  } catch (error) {
    const bank = await findBank(ctx, id)
    return bankForm(ctx, { ...(bank ? { bank } : {}), values }, { failure: formFailure(error), canManage: true }, 422)
  }
}

// --- Ölçü birimleri ----------------------------------------------------------------------

/** "1 DTN = 100 KGM" gibi oran metni; referans birim kendi kategorisinin birimidir. */
function factorText(uom: UomDto, all: readonly UomDto[]): string {
  const reference = all.find((u) => u.categoryCode === uom.categoryCode && u.isReference)
  if (!reference || reference.code === uom.code) return __('Referans birim')
  const { numerator, denominator } = uom.factor
  const amount = denominator === 1 ? String(numerator) : `${numerator}/${denominator}`
  return `1 ${uom.code} = ${amount} ${reference.code}`
}

export async function uoms(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, categories] = await Promise.all([
    ctx.queries.ask(ListUoms, { includeInactive: true }),
    ctx.queries.ask(ListUomCategories, {}),
  ])
  return respond.view('base::master-data/uoms/index', {
    groups: categories.map((c) => ({ category: c, uoms: all.filter((u) => u.categoryCode === c.code) })),
    factorText: (u: UomDto) => factorText(u, all),
    total: all.length,
    canManage: await ctx.can(MANAGE),
    links: { create: ctx.url('uoms.new'), show: (code: string) => ctx.url('uoms.show', { code }) },
  })
}

async function uomForm(
  ctx: HttpRequestContext,
  data: { uom?: UomDto; values: Record<string, unknown> },
  extra: { failure?: FormFailure; saved?: string; canManage: boolean },
  status?: number
): Promise<HttpResponse> {
  const [all, categories] = await Promise.all([
    ctx.queries.ask(ListUoms, { includeInactive: true }),
    ctx.queries.ask(ListUomCategories, {}),
  ])
  const action = data.uom ? ctx.url('uoms.update', { code: data.uom.code }) : ctx.url('uoms.store')
  return respond.view(
    'base::master-data/uoms/form',
    {
      ...data,
      ...extra,
      factor: data.uom ? factorText(data.uom, all) : '',
      categoryUnits: data.uom
        ? all
            .filter((u) => u.categoryCode === data.uom!.categoryCode && u.isActive)
            .map((u) => ({
              code: u.code,
              name: u.name,
              factor: factorText(u, all),
              current: u.code === data.uom!.code,
            }))
        : [],
      categoryOptions: categories.map((c) => {
        const reference = all.find((u) => u.categoryCode === c.code && u.isReference)
        return {
          value: c.code,
          label: c.name,
          sublabel: c.isConvertible ? __('Referans: {code}', { code: reference?.code ?? '—' }) : __('Genel çevrim yok'),
        }
      }),
      links: { index: ctx.url('uoms.index'), action },
    },
    status
  )
}

async function findUom(ctx: HttpRequestContext, code: string): Promise<UomDto | undefined> {
  return (await ctx.queries.ask(ListUoms, { includeInactive: true })).find((u) => u.code === code)
}

export async function uomCreate(ctx: HttpRequestContext): Promise<HttpResponse> {
  return uomForm(ctx, { values: { factorNumerator: '1', factorDenominator: '1', rounding: '0' } }, { canManage: true })
}

export async function uomStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    code: str(ctx.body.code),
    categoryCode: str(ctx.body.categoryCode),
    name: str(ctx.body.name),
    symbol: str(ctx.body.symbol),
    factorNumerator: str(ctx.body.factorNumerator),
    factorDenominator: str(ctx.body.factorDenominator),
    rounding: str(ctx.body.rounding),
  }
  try {
    const uom = await ctx.commands.dispatch(CreateUom, {
      ...values,
      factorNumerator: Number(values.factorNumerator),
      factorDenominator: Number(values.factorDenominator),
      rounding: Number(values.rounding || '0'),
    })
    return respond.redirect(`${ctx.url('uoms.show', { code: uom.code })}?saved=1`)
  } catch (error) {
    return uomForm(ctx, { values }, { failure: formFailure(error), canManage: true }, 422)
  }
}

export async function uomShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const uom = await findUom(ctx, ctx.params.code!)
  if (!uom) return respond.redirect(ctx.url('uoms.index'))
  return uomForm(
    ctx,
    { uom, values: { ...uom, rounding: String(uom.rounding) } },
    { canManage: await ctx.can(MANAGE), ...saved(ctx, __('Ölçü birimi kaydedildi.')) }
  )
}

export async function uomUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const code = ctx.params.code!
  const values = {
    name: str(ctx.body.name),
    symbol: str(ctx.body.symbol),
    rounding: str(ctx.body.rounding),
    isActive: active(ctx),
  }
  try {
    await ctx.commands.dispatch(UpdateUom, {
      code,
      version: Number(ctx.body.version),
      name: values.name,
      symbol: values.symbol,
      rounding: Number(values.rounding || '0'),
      isActive: values.isActive,
    })
    return respond.redirect(`${ctx.url('uoms.show', { code })}?saved=1`)
  } catch (error) {
    const uom = await findUom(ctx, code)
    return uomForm(ctx, { ...(uom ? { uom } : {}), values }, { failure: formFailure(error), canManage: true }, 422)
  }
}
