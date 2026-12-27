/** Filo · Araç markaları ve modelleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateVehicleModel,
  DeleteVehicleModel,
  GetVehicleModel,
  PageVehicleModels,
  UpdateVehicleModel,
  VehicleModelBodyOptions,
  type VehicleModelDto,
  type VehicleModelInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'vehicle-models'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.vehicle-model.create'), ctx.can('fleet.vehicle-model.update'), ctx.can('fleet.vehicle-model.delete')])
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'brand', label: 'Marka' },
  { value: 'name', label: 'Model' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate]] = await Promise.all([
    can(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageVehicleModels, { grid })
  return respond.view('fleet::vehicle-models/index', {
    canCreate,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.brand, d.name, optionLabel(VehicleModelBodyOptions, d.body), d.active ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  brand: string
  name: string
  body: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: VehicleModelDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'fleet::vehicle-models/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni araç modeli'),
      number: record ? record.brand : '',
      values,
      options: {
        body: VehicleModelBodyOptions,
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

const valuesOf = (d: VehicleModelDto): Values => ({
  brand: d.brand,
  name: d.name,
  body: d.body ?? '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  brand: str(ctx.body.brand),
  name: str(ctx.body.name),
  body: str(ctx.body.body),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    brand: v.brand,
    name: v.name,
    ...(v.body ? { body: v.body } : {}),
    active: v.active === 'true',
  }) as VehicleModelInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  body: 'car',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateVehicleModel, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetVehicleModel, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetVehicleModel, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateVehicleModel, {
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
  const record = await ctx.queries.ask(GetVehicleModel, { id: ctx.params.id! })
  return respond.view('fleet::vehicle-models/delete', {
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
    await ctx.commands.dispatch(DeleteVehicleModel, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetVehicleModel, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
