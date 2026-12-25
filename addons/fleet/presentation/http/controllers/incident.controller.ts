/** Filo · Hasar ve cezalar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateIncident,
  DeleteIncident,
  GetIncident,
  PageIncidents,
  UpdateIncident,
  IncidentTypeOptions,
  ListVehicles,
  ListDrivers,
  ListIncidentLinkChoices,
  type IncidentDto,
  type IncidentInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'incidents'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.incident.create'), ctx.can('fleet.incident.update'), ctx.can('fleet.incident.delete')])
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
const driverOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListIncidentLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('fleet.incident.report'), ctx.can('fleet.incident.export')])
  return [
    ...(canReport ? [{ text: 'Hasar ve ceza raporu', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, vehicleChoices, driverChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    vehicleOptions(ctx),
    driverOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: 'Kayıt no' },
    { value: 'vehicleId', label: 'Araç', options: vehicleChoices },
    { value: 'driverId', label: 'Sürücü', options: driverChoices },
    { value: 'driverUserId', label: 'Sürücünün kullanıcısı', options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageIncidents, { grid })
  return respond.view('fleet::incidents/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(vehicleChoices, d.vehicleId), optionLabel(IncidentTypeOptions, d.type), dmy(d.occurredOn), optionLabel(driverChoices, d.driverId), optionLabel(baseUserChoices, d.driverUserId)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  vehicleId: string
  type: string
  occurredOn: string
  driverId: string
  amount: string
  referenceNo: string
  dueOn: string
  chargedToDriver: string
  location: string
  description: string
}

async function form(
  ctx: HttpRequestContext,
  record: IncidentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [vehicleChoices, driverChoices, baseUserChoices] = await Promise.all([vehicleOptions(ctx), driverOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'fleet::incidents/form',
    {
      record: record ?? null,
      title: record ? record.referenceNo : 'Yeni hasar ve ceza',
      number: record ? record.number : '',
      values,
      options: {
        vehicleId: withCurrent(vehicleChoices, values.vehicleId),
        type: IncidentTypeOptions,
        driverId: withCurrent(driverChoices, values.driverId),
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { driverUserId: optionLabel(baseUserChoices, record.driverUserId) } : {},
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

const valuesOf = (d: IncidentDto): Values => ({
  vehicleId: d.vehicleId ?? '',
  type: d.type ?? '',
  occurredOn: d.occurredOn ?? '',
  driverId: d.driverId ?? '',
  amount: d.amount ?? '',
  referenceNo: d.referenceNo,
  dueOn: d.dueOn ?? '',
  chargedToDriver: d.chargedToDriver ? 'true' : '',
  location: d.location,
  description: d.description,
})

const read = (ctx: HttpRequestContext): Values => ({
  vehicleId: str(ctx.body.vehicleId),
  type: str(ctx.body.type),
  occurredOn: str(ctx.body.occurredOn),
  driverId: str(ctx.body.driverId),
  amount: str(ctx.body.amount),
  referenceNo: str(ctx.body.referenceNo),
  dueOn: str(ctx.body.dueOn),
  chargedToDriver: flag(ctx.body.chargedToDriver) ? 'true' : '',
  location: str(ctx.body.location),
  description: str(ctx.body.description),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.vehicleId ? { vehicleId: v.vehicleId } : {}),
    ...(v.type ? { type: v.type } : {}),
    ...(v.occurredOn ? { occurredOn: v.occurredOn } : {}),
    ...(v.driverId ? { driverId: v.driverId } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    referenceNo: v.referenceNo,
    ...(v.dueOn ? { dueOn: v.dueOn } : {}),
    chargedToDriver: v.chargedToDriver === 'true',
    location: v.location,
    description: v.description,
  }) as IncidentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  type: 'damage',
  occurredOn: localDate(new Date()),
  chargedToDriver: '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateIncident, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetIncident, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetIncident, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateIncident, {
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
  const record = await ctx.queries.ask(GetIncident, { id: ctx.params.id! })
  return respond.view('fleet::incidents/delete', {
    record,
    title: record.referenceNo,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteIncident, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetIncident, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
