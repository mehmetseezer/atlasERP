/** Bordro · Avanslar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateAdvance,
  DeleteAdvance,
  GetAdvance,
  PageAdvances,
  UpdateAdvance,
  ListAdvanceLinkChoices,
  type AdvanceDto,
  type AdvanceInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'advances'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.advance.create'), ctx.can('payroll.advance.update'), ctx.can('payroll.advance.delete')])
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
  readable(() => ctx.queries.ask(ListAdvanceLinkChoices, { source: 'hrEmployee' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('payroll.advance.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, hrEmployeeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    hrEmployeeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Avans no') },
    { value: 'employeeId', label: __('Personel'), options: hrEmployeeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageAdvances, { grid })
  return respond.view('payroll::advances/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(hrEmployeeChoices, d.employeeId), dmy(d.paidOn), money(d.amount), d.installments === null ? '' : String(d.installments), money(d.remaining)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  paidOn: string
  amount: string
  installments: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: AdvanceDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [hrEmployeeChoices] = await Promise.all([hrEmployeeOptions(ctx)])
  return respond.view(
    'payroll::advances/form',
    {
      record: record ?? null,
      title: record ? record.notes : __('Yeni avans'),
      number: record ? record.number : '',
      values,
      options: {
        employeeId: withCurrent(hrEmployeeChoices, values.employeeId),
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

const valuesOf = (d: AdvanceDto): Values => ({
  employeeId: d.employeeId ?? '',
  paidOn: d.paidOn ?? '',
  amount: d.amount ?? '',
  installments: d.installments === null ? '' : String(d.installments),
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  paidOn: str(ctx.body.paidOn),
  amount: str(ctx.body.amount),
  installments: str(ctx.body.installments),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.paidOn ? { paidOn: v.paidOn } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    ...(v.installments ? { installments: Number(v.installments) } : {}),
    notes: v.notes,
  }) as AdvanceInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  paidOn: localDate(new Date()),
  installments: '1',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateAdvance, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAdvance, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAdvance, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateAdvance, {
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
  const record = await ctx.queries.ask(GetAdvance, { id: ctx.params.id! })
  return respond.view('payroll::advances/delete', {
    record,
    title: record.notes,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteAdvance, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetAdvance, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
