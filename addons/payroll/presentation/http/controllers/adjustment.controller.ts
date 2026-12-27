/** Bordro · Değişken girişler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateAdjustment,
  DeleteAdjustment,
  GetAdjustment,
  PageAdjustments,
  UpdateAdjustment,
  ListPeriods,
  ListItems,
  ListAdjustmentLinkChoices,
  type AdjustmentDto,
  type AdjustmentInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'adjustments'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.adjustment.create'), ctx.can('payroll.adjustment.update'), ctx.can('payroll.adjustment.delete')])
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

const periodOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListPeriods, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const hrEmployeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListAdjustmentLinkChoices, { source: 'hrEmployee' }))
const itemOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListItems, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('payroll.adjustment.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, periodChoices, hrEmployeeChoices, itemChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    periodOptions(ctx),
    hrEmployeeOptions(ctx),
    itemOptions(ctx),
  ])
  const fields = [
    { value: 'periodId', label: __('Dönem'), options: periodChoices },
    { value: 'employeeId', label: __('Personel'), options: hrEmployeeChoices },
    { value: 'itemId', label: __('Ödeme ya da kesinti türü'), options: itemChoices },
    { value: 'note', label: __('Açıklama') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageAdjustments, { grid })
  return respond.view('payroll::adjustments/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(periodChoices, d.periodId), optionLabel(hrEmployeeChoices, d.employeeId), optionLabel(itemChoices, d.itemId), money(d.amount), d.note],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  periodId: string
  employeeId: string
  itemId: string
  amount: string
  note: string
}

async function form(
  ctx: HttpRequestContext,
  record: AdjustmentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [periodChoices, hrEmployeeChoices, itemChoices] = await Promise.all([periodOptions(ctx), hrEmployeeOptions(ctx), itemOptions(ctx)])
  return respond.view(
    'payroll::adjustments/form',
    {
      record: record ?? null,
      title: record ? record.note : __('Yeni değişken giriş'),
      number: record ? record.note : '',
      values,
      options: {
        periodId: withCurrent(periodChoices, values.periodId),
        employeeId: withCurrent(hrEmployeeChoices, values.employeeId),
        itemId: withCurrent(itemChoices, values.itemId),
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

const valuesOf = (d: AdjustmentDto): Values => ({
  periodId: d.periodId ?? '',
  employeeId: d.employeeId ?? '',
  itemId: d.itemId ?? '',
  amount: d.amount ?? '',
  note: d.note,
})

const read = (ctx: HttpRequestContext): Values => ({
  periodId: str(ctx.body.periodId),
  employeeId: str(ctx.body.employeeId),
  itemId: str(ctx.body.itemId),
  amount: str(ctx.body.amount),
  note: str(ctx.body.note),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.periodId ? { periodId: v.periodId } : {}),
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.itemId ? { itemId: v.itemId } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    note: v.note,
  }) as AdjustmentInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateAdjustment, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateAdjustment, {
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
  const record = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
  return respond.view('payroll::adjustments/delete', {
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
    await ctx.commands.dispatch(DeleteAdjustment, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
