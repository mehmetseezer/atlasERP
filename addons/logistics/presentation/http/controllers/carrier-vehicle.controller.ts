/** Nakliye · Dış araçlar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCarrierVehicle,
  DeleteCarrierVehicle,
  GetCarrierVehicle,
  PageCarrierVehicles,
  UpdateCarrierVehicle,
  CarrierVehicleOwnershipOptions,
  CarrierVehicleBodyOptions,
  ListCarriers,
  CarrierVehiclePanel,
  type CarrierVehicleDto,
  type CarrierVehicleInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'carrier-vehicles'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.carrier-vehicle.create'), ctx.can('logistics.carrier-vehicle.update'), ctx.can('logistics.carrier-vehicle.delete')])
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
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('logistics.carrier-vehicle.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, carrierChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    carrierOptions(ctx),
  ])
  const fields = [
    { value: 'plate', label: __('Plaka') },
    { value: 'carrierId', label: __('Nakliyeci'), options: carrierChoices },
    { value: 'ownerName', label: __('Ruhsat sahibi') },
    { value: 'trailerPlate', label: __('Dorse plakası') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageCarrierVehicles, { grid })
  return respond.view('logistics::carrier-vehicles/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.plate, optionLabel(carrierChoices, d.carrierId), optionLabel(CarrierVehicleOwnershipOptions, d.ownership), d.ownerName, optionLabel(CarrierVehicleBodyOptions, d.body), d.trailerPlate],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  plate: string
  carrierId: string
  ownership: string
  ownerName: string
  body: string
  trailerPlate: string
  capacityKg: string
  active: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: CarrierVehicleDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [carrierChoices] = await Promise.all([carrierOptions(ctx)])
  const panels = record ? await ctx.panels(CarrierVehiclePanel, { carrierVehicleId: record.id }) : []
  return respond.view(
    'logistics::carrier-vehicles/form',
    {
      record: record ?? null,
      title: record ? record.ownerName : __('Yeni dış araç'),
      number: record ? record.plate : '',
      values,
      options: {
        carrierId: withCurrent(carrierChoices, values.carrierId),
        ownership: CarrierVehicleOwnershipOptions,
        body: CarrierVehicleBodyOptions,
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

const valuesOf = (d: CarrierVehicleDto): Values => ({
  plate: d.plate,
  carrierId: d.carrierId ?? '',
  ownership: d.ownership ?? '',
  ownerName: d.ownerName,
  body: d.body ?? '',
  trailerPlate: d.trailerPlate,
  capacityKg: d.capacityKg === null ? '' : String(d.capacityKg),
  active: d.active ? 'true' : '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  plate: str(ctx.body.plate),
  carrierId: str(ctx.body.carrierId),
  ownership: str(ctx.body.ownership),
  ownerName: str(ctx.body.ownerName),
  body: str(ctx.body.body),
  trailerPlate: str(ctx.body.trailerPlate),
  capacityKg: str(ctx.body.capacityKg),
  active: flag(ctx.body.active) ? 'true' : '',
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    plate: v.plate,
    ...(v.carrierId ? { carrierId: v.carrierId } : {}),
    ...(v.ownership ? { ownership: v.ownership } : {}),
    ownerName: v.ownerName,
    ...(v.body ? { body: v.body } : {}),
    trailerPlate: v.trailerPlate,
    ...(v.capacityKg ? { capacityKg: Number(v.capacityKg) } : {}),
    active: v.active === 'true',
    notes: v.notes,
  }) as CarrierVehicleInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  ownership: 'unknown',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCarrierVehicle, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCarrierVehicle, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCarrierVehicle, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCarrierVehicle, {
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
  const record = await ctx.queries.ask(GetCarrierVehicle, { id: ctx.params.id! })
  return respond.view('logistics::carrier-vehicles/delete', {
    record,
    title: record.ownerName,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteCarrierVehicle, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCarrierVehicle, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
