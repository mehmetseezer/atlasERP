/** Filo · Servisler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateService,
  DeleteService,
  GetService,
  PageServices,
  UpdateService,
  ListVehicles,
  ListServiceTypes,
  ListServiceLinkChoices,
  type ServiceDto,
  type ServiceInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { billActions, createBill } from '../billing.ts'
import { outsideOptions } from '../outside.ts'

const PREFIX = 'services'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.service.create'), ctx.can('fleet.service.update'), ctx.can('fleet.service.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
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

const vehicleOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListServiceLinkChoices, { source: 'baseUser' }))
const serviceTypeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListServiceTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('fleet.service.report'), ctx.can('fleet.service.export')])
  return [
    ...(canReport ? [{ text: __('Servis gideri'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, vehicleChoices, baseUserChoices, serviceTypeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    vehicleOptions(ctx),
    baseUserOptions(ctx),
    serviceTypeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Kayıt no') },
    { value: 'vehicleId', label: __('Araç'), options: vehicleChoices },
    { value: 'driverUserId', label: __('Sürücünün kullanıcısı'), options: baseUserChoices },
    { value: 'typeId', label: __('Servis türü'), options: serviceTypeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageServices, { grid })
  return respond.view('fleet::services/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(vehicleChoices, d.vehicleId), optionLabel(baseUserChoices, d.driverUserId), optionLabel(serviceTypeChoices, d.typeId), dmy(d.doneOn), d.odometer === null ? '' : String(d.odometer)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  vehicleId: string
  typeId: string
  doneOn: string
  odometer: string
  vendorId: string
  cost: string
  description: string
  nextDueKm: string
  nextDueOn: string
}

async function form(
  ctx: HttpRequestContext,
  record: ServiceDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [vehicleChoices, baseUserChoices, serviceTypeChoices] = await Promise.all([vehicleOptions(ctx), baseUserOptions(ctx), serviceTypeOptions(ctx)])
  return respond.view(
    'fleet::services/form',
    {
      record: record ?? null,
      title: record ? [optionLabel(vehicleChoices, record.vehicleId), optionLabel(serviceTypeChoices, record.typeId)].join(' ') : __('Yeni servis kaydı'),
      number: record ? record.number : '',
      values,
      options: {
        vehicleId: withCurrent(vehicleChoices, values.vehicleId),
        vendorId: await outsideOptions(ctx, 'partner', values.vendorId),
        typeId: withCurrent(serviceTypeChoices, values.typeId),
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { driverUserId: optionLabel(baseUserChoices, record.driverUserId), remindedOn: dmy(record.remindedOn) } : {},
      deletable: !!record && canDelete,
      ...(await billActions(ctx, record ? ctx.url(`${PREFIX}.bill`, { id: record.id }) : '', record)),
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

const valuesOf = (d: ServiceDto): Values => ({
  vehicleId: d.vehicleId ?? '',
  typeId: d.typeId ?? '',
  doneOn: d.doneOn ?? '',
  odometer: d.odometer === null ? '' : String(d.odometer),
  vendorId: d.vendorId,
  cost: d.cost ?? '',
  description: d.description,
  nextDueKm: d.nextDueKm === null ? '' : String(d.nextDueKm),
  nextDueOn: d.nextDueOn ?? '',
})

const read = (ctx: HttpRequestContext): Values => ({
  vehicleId: str(ctx.body.vehicleId),
  typeId: str(ctx.body.typeId),
  doneOn: str(ctx.body.doneOn),
  odometer: str(ctx.body.odometer),
  vendorId: str(ctx.body.vendorId),
  cost: str(ctx.body.cost),
  description: str(ctx.body.description),
  nextDueKm: str(ctx.body.nextDueKm),
  nextDueOn: str(ctx.body.nextDueOn),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.vehicleId ? { vehicleId: v.vehicleId } : {}),
    ...(v.typeId ? { typeId: v.typeId } : {}),
    ...(v.doneOn ? { doneOn: v.doneOn } : {}),
    ...(v.odometer ? { odometer: Number(v.odometer) } : {}),
    vendorId: v.vendorId,
    ...(v.cost ? { cost: v.cost } : {}),
    description: v.description,
    ...(v.nextDueKm ? { nextDueKm: Number(v.nextDueKm) } : {}),
    ...(v.nextDueOn ? { nextDueOn: v.nextDueOn } : {}),
  }) as ServiceInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  doneOn: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateService, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetService, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetService, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateService, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function bill(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetService, { id: ctx.params.id! })
  const failure = await createBill(ctx, 'service', record.id)
  return failure ? form(ctx, record, valuesOf(record), { failure }, 422) : respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetService, { id: ctx.params.id! })
  return respond.view('fleet::services/delete', {
    record,
    title: [optionLabel(await vehicleOptions(ctx), record.vehicleId), optionLabel(await serviceTypeOptions(ctx), record.typeId)].join(' '),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteService, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetService, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
