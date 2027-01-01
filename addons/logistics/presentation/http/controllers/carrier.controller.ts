/** Nakliye · Nakliyeciler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCarrier,
  DeleteCarrier,
  GetCarrier,
  PageCarriers,
  UpdateCarrier,
  CarrierKindOptions,
  CarrierLicenceOptions,
  ListCarrierLinkChoices,
  CarrierPanel,
  type CarrierDto,
  type CarrierInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'carriers'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.carrier.create'), ctx.can('logistics.carrier.update'), ctx.can('logistics.carrier.delete')])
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
  readable(() => ctx.queries.ask(ListCarrierLinkChoices, { source: 'contactsPartner' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('logistics.carrier.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'name', label: 'Ad' },
  { value: 'contactName', label: 'Aranacak kişi' },
  { value: 'phone', label: 'Telefon' },
  { value: 'regions', label: 'Çalıştığı bölgeler' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports] = await Promise.all([
    can(ctx),
    outputs(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageCarriers, { grid })
  return respond.view('logistics::carriers/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.name, optionLabel(CarrierKindOptions, d.kind), optionLabel(CarrierLicenceOptions, d.licence), d.contactName, d.phone, d.regions, d.active ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  partnerId: string
  name: string
  kind: string
  licence: string
  licenceNo: string
  contactName: string
  phone: string
  regions: string
  active: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: CarrierDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [contactsPartnerChoices] = await Promise.all([contactsPartnerOptions(ctx)])
  const panels = record ? await ctx.panels(CarrierPanel, { carrierId: record.id }) : []
  return respond.view(
    'logistics::carriers/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni nakliyeci'),
      number: record ? record.name : '',
      values,
      options: {
        partnerId: withCurrent(contactsPartnerChoices, values.partnerId),
        kind: CarrierKindOptions,
        licence: CarrierLicenceOptions,
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      panels,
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

const valuesOf = (d: CarrierDto): Values => ({
  partnerId: d.partnerId ?? '',
  name: d.name,
  kind: d.kind ?? '',
  licence: d.licence ?? '',
  licenceNo: d.licenceNo,
  contactName: d.contactName,
  phone: d.phone,
  regions: d.regions,
  active: d.active ? 'true' : '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  partnerId: str(ctx.body.partnerId),
  name: str(ctx.body.name),
  kind: str(ctx.body.kind),
  licence: str(ctx.body.licence),
  licenceNo: str(ctx.body.licenceNo),
  contactName: str(ctx.body.contactName),
  phone: str(ctx.body.phone),
  regions: str(ctx.body.regions),
  active: flag(ctx.body.active) ? 'true' : '',
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.partnerId ? { partnerId: v.partnerId } : {}),
    name: v.name,
    ...(v.kind ? { kind: v.kind } : {}),
    ...(v.licence ? { licence: v.licence } : {}),
    licenceNo: v.licenceNo,
    contactName: v.contactName,
    phone: v.phone,
    regions: v.regions,
    active: v.active === 'true',
    notes: v.notes,
  }) as CarrierInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  kind: 'company',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCarrier, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCarrier, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCarrier, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCarrier, {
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
  const record = await ctx.queries.ask(GetCarrier, { id: ctx.params.id! })
  return respond.view('logistics::carriers/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteCarrier, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCarrier, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
