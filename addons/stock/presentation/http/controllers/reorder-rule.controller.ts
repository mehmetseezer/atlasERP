/** Stok yönetimi · Yeniden sipariş kuralları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateReorderRule,
  DeleteReorderRule,
  GetReorderRule,
  PageReorderRules,
  UpdateReorderRule,
  ReorderRuleRouteOptions,
  ListWarehouses,
  ListReorderRuleLinkChoices,
  type ReorderRuleDto,
  type ReorderRuleInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'reorder-rules'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('stock.reorder-rule.create'), ctx.can('stock.reorder-rule.update'), ctx.can('stock.reorder-rule.delete')])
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

const productVariantOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListReorderRuleLinkChoices, { source: 'productVariant' }))
const warehouseOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListWarehouses, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('stock.reorder-rule.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, productVariantChoices, warehouseChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    productVariantOptions(ctx),
    warehouseOptions(ctx),
  ])
  const fields = [
    { value: 'variantId', label: __('Ürün'), options: productVariantChoices },
    { value: 'warehouseId', label: __('Depo'), options: warehouseChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageReorderRules, { grid })
  return respond.view('stock::reorder-rules/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(productVariantChoices, d.variantId), optionLabel(warehouseChoices, d.warehouseId), num(d.minQty), num(d.maxQty), num(d.multipleQty), optionLabel(ReorderRuleRouteOptions, d.route)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  variantId: string
  warehouseId: string
  minQty: string
  maxQty: string
  multipleQty: string
  route: string
  leadDays: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: ReorderRuleDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [productVariantChoices, warehouseChoices] = await Promise.all([productVariantOptions(ctx), warehouseOptions(ctx)])
  return respond.view(
    'stock::reorder-rules/form',
    {
      record: record ?? null,
      title: record ? __('Yeniden sipariş kuralı') : __('Yeni yeniden sipariş kuralı'),
      number: record ? '' : '',
      values,
      options: {
        variantId: withCurrent(productVariantChoices, values.variantId),
        warehouseId: withCurrent(warehouseChoices, values.warehouseId),
        route: ReorderRuleRouteOptions,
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

const valuesOf = (d: ReorderRuleDto): Values => ({
  variantId: d.variantId ?? '',
  warehouseId: d.warehouseId ?? '',
  minQty: d.minQty ?? '',
  maxQty: d.maxQty ?? '',
  multipleQty: d.multipleQty ?? '',
  route: d.route ?? '',
  leadDays: d.leadDays === null ? '' : String(d.leadDays),
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  variantId: str(ctx.body.variantId),
  warehouseId: str(ctx.body.warehouseId),
  minQty: str(ctx.body.minQty),
  maxQty: str(ctx.body.maxQty),
  multipleQty: str(ctx.body.multipleQty),
  route: str(ctx.body.route),
  leadDays: str(ctx.body.leadDays),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.variantId ? { variantId: v.variantId } : {}),
    ...(v.warehouseId ? { warehouseId: v.warehouseId } : {}),
    ...(v.minQty ? { minQty: v.minQty } : {}),
    ...(v.maxQty ? { maxQty: v.maxQty } : {}),
    ...(v.multipleQty ? { multipleQty: v.multipleQty } : {}),
    ...(v.route ? { route: v.route } : {}),
    ...(v.leadDays ? { leadDays: Number(v.leadDays) } : {}),
    active: v.active === 'true',
  }) as ReorderRuleInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  route: 'buy',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateReorderRule, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetReorderRule, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetReorderRule, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateReorderRule, {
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
  const record = await ctx.queries.ask(GetReorderRule, { id: ctx.params.id! })
  return respond.view('stock::reorder-rules/delete', {
    record,
    title: __('Yeniden sipariş kuralı'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteReorderRule, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetReorderRule, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
