/** Bordro · İcralar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateGarnishment,
  DeleteGarnishment,
  GetGarnishment,
  PageGarnishments,
  UpdateGarnishment,
  GarnishmentKindOptions,
  ListGarnishmentLinkChoices,
  type GarnishmentDto,
  type GarnishmentInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'garnishments'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.garnishment.create'), ctx.can('payroll.garnishment.update'), ctx.can('payroll.garnishment.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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

const hrEmployeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListGarnishmentLinkChoices, { source: 'hrEmployee' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], hrEmployeeChoices] = await Promise.all([
    can(ctx),
    hrEmployeeOptions(ctx),
  ])
  const fields = [
    { value: 'employeeId', label: __('Personel'), options: hrEmployeeChoices },
    { value: 'fileNo', label: __('Dosya no') },
    { value: 'office', label: __('İcra dairesi') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageGarnishments, { grid })
  return respond.view('payroll::garnishments/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(hrEmployeeChoices, d.employeeId), optionLabel(GarnishmentKindOptions, d.kind), d.fileNo, d.office, dmy(d.receivedOn), money(d.total)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  kind: string
  fileNo: string
  office: string
  receivedOn: string
  total: string
  monthlyAmount: string
  rate: string
  priority: string
  isActive: string
}

async function form(
  ctx: HttpRequestContext,
  record: GarnishmentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [hrEmployeeChoices] = await Promise.all([hrEmployeeOptions(ctx)])
  return respond.view(
    'payroll::garnishments/form',
    {
      record: record ?? null,
      title: record ? record.office : __('Yeni icra'),
      number: record ? record.fileNo : '',
      values,
      options: {
        employeeId: withCurrent(hrEmployeeChoices, values.employeeId),
        kind: GarnishmentKindOptions,
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { remaining: money(record.remaining) } : {},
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

const valuesOf = (d: GarnishmentDto): Values => ({
  employeeId: d.employeeId ?? '',
  kind: d.kind ?? '',
  fileNo: d.fileNo,
  office: d.office,
  receivedOn: d.receivedOn ?? '',
  total: d.total ?? '',
  monthlyAmount: d.monthlyAmount ?? '',
  rate: d.rate ?? '',
  priority: d.priority === null ? '' : String(d.priority),
  isActive: d.isActive ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  kind: str(ctx.body.kind),
  fileNo: str(ctx.body.fileNo),
  office: str(ctx.body.office),
  receivedOn: str(ctx.body.receivedOn),
  total: str(ctx.body.total),
  monthlyAmount: str(ctx.body.monthlyAmount),
  rate: str(ctx.body.rate),
  priority: str(ctx.body.priority),
  isActive: flag(ctx.body.isActive) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.kind ? { kind: v.kind } : {}),
    fileNo: v.fileNo,
    office: v.office,
    ...(v.receivedOn ? { receivedOn: v.receivedOn } : {}),
    ...(v.total ? { total: v.total } : {}),
    ...(v.monthlyAmount ? { monthlyAmount: v.monthlyAmount } : {}),
    ...(v.rate ? { rate: v.rate } : {}),
    ...(v.priority ? { priority: Number(v.priority) } : {}),
    isActive: v.isActive === 'true',
  }) as GarnishmentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  kind: 'execution',
  receivedOn: localDate(new Date()),
  priority: '1',
  isActive: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateGarnishment, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetGarnishment, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetGarnishment, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateGarnishment, {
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
  const record = await ctx.queries.ask(GetGarnishment, { id: ctx.params.id! })
  return respond.view('payroll::garnishments/delete', {
    record,
    title: record.office,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteGarnishment, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetGarnishment, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
