/** Filo · Yakıt kayıtları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateFuelLog,
  DeleteFuelLog,
  GetFuelLog,
  PageFuelLogs,
  UpdateFuelLog,
  ListVehicles,
  ListDrivers,
  ListFuelLogLinkChoices,
  type FuelLogDto,
  type FuelLogInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { billActions, createBill } from '../billing.ts'
import { outsideOptions } from '../outside.ts'

const PREFIX = 'fuel-logs'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.fuel-log.create'), ctx.can('fleet.fuel-log.update'), ctx.can('fleet.fuel-log.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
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
const driverOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListFuelLogLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('fleet.fuel-log.report'), ctx.can('fleet.fuel-log.export')])
  return [
    ...(canReport ? [{ text: __('Yakıt gideri'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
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
    { value: 'number', label: __('Kayıt no') },
    { value: 'vehicleId', label: __('Araç'), options: vehicleChoices },
    { value: 'driverId', label: __('Sürücü'), options: driverChoices },
    { value: 'driverUserId', label: __('Sürücünün kullanıcısı'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageFuelLogs, { grid })
  return respond.view('fleet::fuel-logs/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(vehicleChoices, d.vehicleId), optionLabel(driverChoices, d.driverId), optionLabel(baseUserChoices, d.driverUserId), dmy(d.fueledOn), num(d.liters)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  vehicleId: string
  fueledOn: string
  liters: string
  amount: string
  odometer: string
  fullTank: string
  station: string
  vendorId: string
  cardNo: string
  receiptNo: string
  note: string
}

async function form(
  ctx: HttpRequestContext,
  record: FuelLogDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [vehicleChoices, driverChoices, baseUserChoices] = await Promise.all([vehicleOptions(ctx), driverOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'fleet::fuel-logs/form',
    {
      record: record ?? null,
      title: record ? [optionLabel(vehicleChoices, record.vehicleId), __('yakıt'), dmy(record.fueledOn)].join(' ') : __('Yeni yakıt kaydı'),
      number: record ? record.number : '',
      values,
      options: {
        vehicleId: withCurrent(vehicleChoices, values.vehicleId),
        vendorId: await outsideOptions(ctx, 'partner', values.vendorId),
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { driverId: optionLabel(driverChoices, record.driverId), driverUserId: optionLabel(baseUserChoices, record.driverUserId), consumption: num(record.consumption) } : {},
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

const valuesOf = (d: FuelLogDto): Values => ({
  vehicleId: d.vehicleId ?? '',
  fueledOn: d.fueledOn ?? '',
  liters: d.liters ?? '',
  amount: d.amount ?? '',
  odometer: d.odometer === null ? '' : String(d.odometer),
  fullTank: d.fullTank ? 'true' : '',
  station: d.station,
  vendorId: d.vendorId,
  cardNo: d.cardNo,
  receiptNo: d.receiptNo,
  note: d.note,
})

const read = (ctx: HttpRequestContext): Values => ({
  vehicleId: str(ctx.body.vehicleId),
  fueledOn: str(ctx.body.fueledOn),
  liters: str(ctx.body.liters),
  amount: str(ctx.body.amount),
  odometer: str(ctx.body.odometer),
  fullTank: flag(ctx.body.fullTank) ? 'true' : '',
  station: str(ctx.body.station),
  vendorId: str(ctx.body.vendorId),
  cardNo: str(ctx.body.cardNo),
  receiptNo: str(ctx.body.receiptNo),
  note: str(ctx.body.note),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.vehicleId ? { vehicleId: v.vehicleId } : {}),
    ...(v.fueledOn ? { fueledOn: v.fueledOn } : {}),
    ...(v.liters ? { liters: v.liters } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    ...(v.odometer ? { odometer: Number(v.odometer) } : {}),
    fullTank: v.fullTank === 'true',
    station: v.station,
    vendorId: v.vendorId,
    cardNo: v.cardNo,
    receiptNo: v.receiptNo,
    note: v.note,
  }) as FuelLogInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  fueledOn: localDate(new Date()),
  fullTank: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateFuelLog, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetFuelLog, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetFuelLog, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateFuelLog, {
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
  const record = await ctx.queries.ask(GetFuelLog, { id: ctx.params.id! })
  const failure = await createBill(ctx, 'fuel-log', record.id)
  return failure ? form(ctx, record, valuesOf(record), { failure }, 422) : respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetFuelLog, { id: ctx.params.id! })
  return respond.view('fleet::fuel-logs/delete', {
    record,
    title: [optionLabel(await vehicleOptions(ctx), record.vehicleId), __('yakıt'), dmy(record.fueledOn)].join(' '),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteFuelLog, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetFuelLog, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
