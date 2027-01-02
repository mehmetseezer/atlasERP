/** Nakliye · Hat fiyatları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateRate,
  DeleteRate,
  GetRate,
  PageRates,
  UpdateRate,
  RateBodyOptions,
  RateBasisOptions,
  ListRateLinkChoices,
  type RateDto,
  type RateInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'rates'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.rate.create'), ctx.can('logistics.rate.update'), ctx.can('logistics.rate.delete')])
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListRateLinkChoices, { source: 'contactsPartner' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], contactsPartnerChoices] = await Promise.all([
    can(ctx),
    contactsPartnerOptions(ctx),
  ])
  const fields = [
    { value: 'customerId', label: __('Müşteri'), options: contactsPartnerChoices },
    { value: 'loadPlace', label: __('Nereden') },
    { value: 'unloadPlace', label: __('Nereye') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageRates, { grid })
  return respond.view('logistics::rates/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(contactsPartnerChoices, d.customerId), d.loadPlace, d.unloadPlace, optionLabel(RateBodyOptions, d.body), optionLabel(RateBasisOptions, d.basis), money(d.price)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  customerId: string
  loadPlace: string
  unloadPlace: string
  body: string
  basis: string
  price: string
  validFrom: string
  validTo: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: RateDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [contactsPartnerChoices] = await Promise.all([contactsPartnerOptions(ctx)])
  return respond.view(
    'logistics::rates/form',
    {
      record: record ?? null,
      title: record ? record.unloadPlace : __('Yeni hat fiyatı'),
      number: record ? record.loadPlace : '',
      values,
      options: {
        customerId: withCurrent(contactsPartnerChoices, values.customerId),
        body: RateBodyOptions,
        basis: RateBasisOptions,
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: RateDto): Values => ({
  customerId: d.customerId ?? '',
  loadPlace: d.loadPlace,
  unloadPlace: d.unloadPlace,
  body: d.body ?? '',
  basis: d.basis ?? '',
  price: d.price ?? '',
  validFrom: d.validFrom ?? '',
  validTo: d.validTo ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  customerId: str(ctx.body.customerId),
  loadPlace: str(ctx.body.loadPlace),
  unloadPlace: str(ctx.body.unloadPlace),
  body: str(ctx.body.body),
  basis: str(ctx.body.basis),
  price: str(ctx.body.price),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.customerId ? { customerId: v.customerId } : {}),
    loadPlace: v.loadPlace,
    unloadPlace: v.unloadPlace,
    ...(v.body ? { body: v.body } : {}),
    ...(v.basis ? { basis: v.basis } : {}),
    ...(v.price ? { price: v.price } : {}),
    ...(v.validFrom ? { validFrom: v.validFrom } : {}),
    ...(v.validTo ? { validTo: v.validTo } : {}),
    notes: v.notes,
  }) as RateInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  basis: 'trip',
  validFrom: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateRate, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRate, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRate, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateRate, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRate, { id: ctx.params.id! })
  return respond.view('logistics::rates/delete', {
    record,
    title: record.unloadPlace,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteRate, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetRate, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
