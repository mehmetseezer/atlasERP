/** Kalite · Ölçüm aletleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateInstrument,
  DeleteInstrument,
  GetInstrument,
  PageInstruments,
  UpdateInstrument,
  ListInstrumentLinkChoices,
  type InstrumentDto,
  type InstrumentInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'instruments'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('quality.instrument.create'), ctx.can('quality.instrument.update'), ctx.can('quality.instrument.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
interface Option {
  readonly value: string
  readonly label: string
}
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

const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListInstrumentLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('quality.instrument.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'code', label: 'Kod' },
  { value: 'name', label: 'Ad' },
  { value: 'serialNo', label: 'Seri no' },
  { value: 'location', label: 'Yeri' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports] = await Promise.all([
    can(ctx),
    outputs(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageInstruments, { grid })
  return respond.view('quality::instruments/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.code, d.name, d.serialNo, d.location, d.intervalDays === null ? '' : String(d.intervalDays), dmy(d.calibratedOn)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  serialNo: string
  location: string
  intervalDays: string
  calibratedOn: string
  certificateNo: string
  responsibleId: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: InstrumentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [baseUserChoices] = await Promise.all([baseUserOptions(ctx)])
  return respond.view(
    'quality::instruments/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni ölçüm aleti'),
      number: record ? record.code : '',
      values,
      options: {
        responsibleId: withCurrent(baseUserChoices, values.responsibleId),
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { nextDueOn: dmy(record.nextDueOn) } : {},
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

const valuesOf = (d: InstrumentDto): Values => ({
  code: d.code,
  name: d.name,
  serialNo: d.serialNo,
  location: d.location,
  intervalDays: d.intervalDays === null ? '' : String(d.intervalDays),
  calibratedOn: d.calibratedOn ?? '',
  certificateNo: d.certificateNo,
  responsibleId: d.responsibleId ?? '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  serialNo: str(ctx.body.serialNo),
  location: str(ctx.body.location),
  intervalDays: str(ctx.body.intervalDays),
  calibratedOn: str(ctx.body.calibratedOn),
  certificateNo: str(ctx.body.certificateNo),
  responsibleId: str(ctx.body.responsibleId),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    serialNo: v.serialNo,
    location: v.location,
    ...(v.intervalDays ? { intervalDays: Number(v.intervalDays) } : {}),
    ...(v.calibratedOn ? { calibratedOn: v.calibratedOn } : {}),
    certificateNo: v.certificateNo,
    ...(v.responsibleId ? { responsibleId: v.responsibleId } : {}),
    active: v.active === 'true',
  }) as InstrumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  intervalDays: '365',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateInstrument, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetInstrument, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetInstrument, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateInstrument, {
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
  const record = await ctx.queries.ask(GetInstrument, { id: ctx.params.id! })
  return respond.view('quality::instruments/delete', {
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
    await ctx.commands.dispatch(DeleteInstrument, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetInstrument, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
