/** Filo · Km okumaları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateOdometerLog,
  DeleteOdometerLog,
  GetOdometerLog,
  PageOdometerLogs,
  UpdateOdometerLog,
  OdometerLogSourceOptions,
  ListVehicles,
  ListOdometerLogLinkChoices,
  type OdometerLogDto,
  type OdometerLogInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'odometer-logs'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.odometer-log.create'), ctx.can('fleet.odometer-log.update'), ctx.can('fleet.odometer-log.delete')])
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
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: 'Listede olmayan kayıt' }]

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: 'Ben' }, ...options]

const vehicleOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListOdometerLogLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('fleet.odometer-log.export')])
  return [
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, vehicleChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    vehicleOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'vehicleId', label: 'Araç', options: vehicleChoices },
    { value: 'driverUserId', label: 'Sürücünün kullanıcısı', options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageOdometerLogs, { grid })
  return respond.view('fleet::odometer-logs/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(vehicleChoices, d.vehicleId), optionLabel(baseUserChoices, d.driverUserId), dmy(d.readOn), d.value === null ? '' : String(d.value), d.replaced ? 'Evet' : 'Hayır', d.totalKm === null ? '' : String(d.totalKm)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  vehicleId: string
  readOn: string
  value: string
  replaced: string
  note: string
}

async function form(
  ctx: HttpRequestContext,
  record: OdometerLogDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [vehicleChoices, baseUserChoices] = await Promise.all([vehicleOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'fleet::odometer-logs/form',
    {
      record: record ?? null,
      title: record ? record.note : 'Yeni km okuması',
      number: record ? record.sourceId : '',
      values,
      options: {
        vehicleId: withCurrent(vehicleChoices, values.vehicleId),
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { driverUserId: optionLabel(baseUserChoices, record.driverUserId), totalKm: record.totalKm === null ? '' : String(record.totalKm), source: optionLabel(OdometerLogSourceOptions, record.source), sourceId: record.sourceId } : {},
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

const valuesOf = (d: OdometerLogDto): Values => ({
  vehicleId: d.vehicleId ?? '',
  readOn: d.readOn ?? '',
  value: d.value === null ? '' : String(d.value),
  replaced: d.replaced ? 'true' : '',
  note: d.note,
})

const read = (ctx: HttpRequestContext): Values => ({
  vehicleId: str(ctx.body.vehicleId),
  readOn: str(ctx.body.readOn),
  value: str(ctx.body.value),
  replaced: flag(ctx.body.replaced) ? 'true' : '',
  note: str(ctx.body.note),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.vehicleId ? { vehicleId: v.vehicleId } : {}),
    ...(v.readOn ? { readOn: v.readOn } : {}),
    ...(v.value ? { value: Number(v.value) } : {}),
    replaced: v.replaced === 'true',
    note: v.note,
  }) as OdometerLogInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  readOn: localDate(new Date()),
  replaced: '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateOdometerLog, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOdometerLog, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOdometerLog, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateOdometerLog, {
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
  const record = await ctx.queries.ask(GetOdometerLog, { id: ctx.params.id! })
  return respond.view('fleet::odometer-logs/delete', {
    record,
    title: record.note,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteOdometerLog, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetOdometerLog, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
