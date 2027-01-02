/** Nakliye · Düzenli işler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateSchedule,
  DeleteSchedule,
  GetSchedule,
  PageSchedules,
  UpdateSchedule,
  OpenScheduledOrders,
  ListOrders,
  type ScheduleDto,
  type ScheduleInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'schedules'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.schedule.create'), ctx.can('logistics.schedule.update'), ctx.can('logistics.schedule.delete')])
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

const orderOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListOrders, {})).filter((d) => !d.parentId).map((d) => ({ value: d.id, label: [d.number, `${d.loadPlace} - ${d.unloadPlace}`, d.cargo].filter(Boolean).join(' · ') || d.id }))
  )

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], orderChoices] = await Promise.all([
    can(ctx),
    orderOptions(ctx),
  ])
  const fields = [
    { value: 'name', label: __('Ad') },
    { value: 'orderId', label: __('Örnek iş'), options: orderChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageSchedules, { grid })
  return respond.view('logistics::schedules/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.name, optionLabel(orderChoices, d.orderId), d.mon ? __('Evet') : __('Hayır'), d.tue ? __('Evet') : __('Hayır'), d.wed ? __('Evet') : __('Hayır'), d.thu ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  orderId: string
  mon: string
  tue: string
  wed: string
  thu: string
  fri: string
  sat: string
  sun: string
  leadDays: string
  startsOn: string
  endsOn: string
  active: string
}

/** Kaydedilen düzenli işin günü gelen işleri hemen açılır; iş açma izni yoksa gece açılır. */
async function openDue(ctx: HttpRequestContext, id: string): Promise<string> {
  const opened = (await ctx.can('logistics.order.create')) ? (await ctx.commands.dispatch(OpenScheduledOrders, { id })).opened : []
  return `${ctx.url(`${PREFIX}.show`, { id })}?saved=1${opened.length ? `&opened=${opened.length}` : ''}`
}

async function form(
  ctx: HttpRequestContext,
  record: ScheduleDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [orderChoices] = await Promise.all([orderOptions(ctx)])
  return respond.view(
    'logistics::schedules/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni düzenli iş'),
      number: record ? record.name : '',
      values,
      openedUntil: record?.openedUntil ? dateText(record.openedUntil) : '',
      options: {
        orderId: withCurrent(orderChoices, values.orderId),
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

const valuesOf = (d: ScheduleDto): Values => ({
  name: d.name,
  orderId: d.orderId ?? '',
  mon: d.mon ? 'true' : '',
  tue: d.tue ? 'true' : '',
  wed: d.wed ? 'true' : '',
  thu: d.thu ? 'true' : '',
  fri: d.fri ? 'true' : '',
  sat: d.sat ? 'true' : '',
  sun: d.sun ? 'true' : '',
  leadDays: d.leadDays === null ? '' : String(d.leadDays),
  startsOn: d.startsOn ?? '',
  endsOn: d.endsOn ?? '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  orderId: str(ctx.body.orderId),
  mon: flag(ctx.body.mon) ? 'true' : '',
  tue: flag(ctx.body.tue) ? 'true' : '',
  wed: flag(ctx.body.wed) ? 'true' : '',
  thu: flag(ctx.body.thu) ? 'true' : '',
  fri: flag(ctx.body.fri) ? 'true' : '',
  sat: flag(ctx.body.sat) ? 'true' : '',
  sun: flag(ctx.body.sun) ? 'true' : '',
  leadDays: str(ctx.body.leadDays),
  startsOn: str(ctx.body.startsOn),
  endsOn: str(ctx.body.endsOn),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    ...(v.orderId ? { orderId: v.orderId } : {}),
    mon: v.mon === 'true',
    tue: v.tue === 'true',
    wed: v.wed === 'true',
    thu: v.thu === 'true',
    fri: v.fri === 'true',
    sat: v.sat === 'true',
    sun: v.sun === 'true',
    ...(v.leadDays ? { leadDays: Number(v.leadDays) } : {}),
    ...(v.startsOn ? { startsOn: v.startsOn } : {}),
    ...(v.endsOn ? { endsOn: v.endsOn } : {}),
    active: v.active === 'true',
  }) as ScheduleInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  leadDays: '1',
  startsOn: localDate(new Date()),
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    return respond.redirect(await openDue(ctx, (await ctx.commands.dispatch(CreateSchedule, inputOf(v))).id))
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetSchedule, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: Number(ctx.query.opened) > 0 ? __('Kaydedildi. Günü gelen {count} iş açıldı.', { count: String(Number(ctx.query.opened)) }) : __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetSchedule, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateSchedule, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(await openDue(ctx, record.id))
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetSchedule, { id: ctx.params.id! })
  return respond.view('logistics::schedules/delete', {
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
    await ctx.commands.dispatch(DeleteSchedule, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetSchedule, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
