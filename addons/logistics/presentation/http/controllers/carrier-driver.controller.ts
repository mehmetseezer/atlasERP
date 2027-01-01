/** Nakliye · Dış şoförler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCarrierDriver,
  DeleteCarrierDriver,
  GetCarrierDriver,
  PageCarrierDrivers,
  UpdateCarrierDriver,
  RevealCarrierDriver,
  CarrierDriverLicenceClassOptions,
  ListCarriers,
  CarrierDriverPanel,
  type CarrierDriverDto,
  type CarrierDriverInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'carrier-drivers'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.carrier-driver.create'), ctx.can('logistics.carrier-driver.update'), ctx.can('logistics.carrier-driver.delete')])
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

const carrierOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCarriers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], carrierChoices] = await Promise.all([
    can(ctx),
    carrierOptions(ctx),
  ])
  const fields = [
    { value: 'name', label: __('Ad soyad') },
    { value: 'carrierId', label: __('Nakliyeci'), options: carrierChoices },
    { value: 'nationalId', label: __('TCKN (tamamı)') },
    { value: 'phone', label: __('Telefon') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageCarrierDrivers, { grid })
  return respond.view('logistics::carrier-drivers/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.name, optionLabel(carrierChoices, d.carrierId), d.nationalId, d.phone, optionLabel(CarrierDriverLicenceClassOptions, d.licenceClass), d.active ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  carrierId: string
  nationalId: string
  phone: string
  licenceClass: string
  active: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: CarrierDriverDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; revealed?: boolean },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const revealable = !extra.revealed && [record?.nationalId].some(Boolean) && (await ctx.can('logistics.carrier-driver.reveal'))
  const [carrierChoices] = await Promise.all([carrierOptions(ctx)])
  const panels = record ? await ctx.panels(CarrierDriverPanel, { carrierDriverId: record.id }) : []
  return respond.view(
    'logistics::carrier-drivers/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni dış şoför'),
      number: record ? record.name : '',
      values,
      options: {
        carrierId: withCurrent(carrierChoices, values.carrierId),
        licenceClass: CarrierDriverLicenceClassOptions,
      },
      editable: record ? canUpdate : canCreate,
      revealable,
      deletable: !!record && canDelete,
      panels,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        reveal: record ? ctx.url(`${PREFIX}.reveal`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: CarrierDriverDto): Values => ({
  name: d.name,
  carrierId: d.carrierId ?? '',
  nationalId: d.nationalId,
  phone: d.phone,
  licenceClass: d.licenceClass ?? '',
  active: d.active ? 'true' : '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  carrierId: str(ctx.body.carrierId),
  nationalId: str(ctx.body.nationalId),
  phone: str(ctx.body.phone),
  licenceClass: str(ctx.body.licenceClass),
  active: flag(ctx.body.active) ? 'true' : '',
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    ...(v.carrierId ? { carrierId: v.carrierId } : {}),
    nationalId: v.nationalId,
    phone: v.phone,
    ...(v.licenceClass ? { licenceClass: v.licenceClass } : {}),
    active: v.active === 'true',
    notes: v.notes,
  }) as CarrierDriverInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCarrierDriver, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCarrierDriver, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

/** Gizli alanları açık gösterir. POST'tur: görüntüleme denetim kaydına yazılır, adres geçmişinden yinelenmez. */
export async function reveal(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCarrierDriver, { id: ctx.params.id! })
  const secrets = await ctx.commands.dispatch(RevealCarrierDriver, { id: record.id })
  return form(ctx, record, { ...valuesOf(record), ...secrets }, { revealed: true })
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCarrierDriver, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCarrierDriver, {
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
  const record = await ctx.queries.ask(GetCarrierDriver, { id: ctx.params.id! })
  return respond.view('logistics::carrier-drivers/delete', {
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
    await ctx.commands.dispatch(DeleteCarrierDriver, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCarrierDriver, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
