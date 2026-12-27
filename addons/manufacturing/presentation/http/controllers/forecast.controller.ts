/** Üretim · Satış tahminleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateForecast,
  DeleteForecast,
  GetForecast,
  PageForecasts,
  UpdateForecast,
  ListForecastLinkChoices,
  type ForecastDetailDto,
  type ForecastDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './forecast-line.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'forecasts'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('manufacturing.forecast.create'), ctx.can('manufacturing.forecast.update'), ctx.can('manufacturing.forecast.delete')])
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

const productVariantOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListForecastLinkChoices, { source: 'productVariant' }))
const stockWarehouseOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListForecastLinkChoices, { source: 'stockWarehouse' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('manufacturing.forecast.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, productVariantChoices, stockWarehouseChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    productVariantOptions(ctx),
    stockWarehouseOptions(ctx),
  ])
  const fields = [
    { value: 'variantId', label: __('Ürün'), options: productVariantChoices },
    { value: 'warehouseId', label: __('Depo'), options: stockWarehouseChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageForecasts, { grid })
  return respond.view('manufacturing::forecasts/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(productVariantChoices, d.variantId), optionLabel(stockWarehouseChoices, d.warehouseId), d.active ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  variantId: string
  warehouseId: string
  active: string
  notes: string
  lines: LineValues[]
}

async function form(
  ctx: HttpRequestContext,
  record: ForecastDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [productVariantChoices, stockWarehouseChoices] = await Promise.all([productVariantOptions(ctx), stockWarehouseOptions(ctx)])
  const editable = record ? canUpdate : canCreate
  return respond.view(
    'manufacturing::forecasts/form',
    {
      record: record ?? null,
      title: record ? __('Satış tahmini') : __('Yeni satış tahmini'),
      number: record ? '' : '',
      values,
      options: {
        variantId: withCurrent(productVariantChoices, values.variantId),
        warehouseId: withCurrent(stockWarehouseChoices, values.warehouseId),
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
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

const valuesOf = (d: ForecastDetailDto): Values => ({
  variantId: d.variantId ?? '',
  warehouseId: d.warehouseId ?? '',
  active: d.active ? 'true' : '',
  notes: d.notes,
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  variantId: str(ctx.body.variantId),
  warehouseId: str(ctx.body.warehouseId),
  active: flag(ctx.body.active) ? 'true' : '',
  notes: str(ctx.body.notes),
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.variantId ? { variantId: v.variantId } : {}),
    ...(v.warehouseId ? { warehouseId: v.warehouseId } : {}),
    active: v.active === 'true',
    notes: v.notes,
    lines: lineInputs(v.lines),
  }) as ForecastDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateForecast, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetForecast, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetForecast, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateForecast, {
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
  const record = await ctx.queries.ask(GetForecast, { id: ctx.params.id! })
  return respond.view('manufacturing::forecasts/delete', {
    record,
    title: __('Satış tahmini'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteForecast, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetForecast, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
