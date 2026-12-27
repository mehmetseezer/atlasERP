/** Üretim · Planlama kuralları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreatePlanningRule,
  DeletePlanningRule,
  GetPlanningRule,
  PagePlanningRules,
  UpdatePlanningRule,
  PlanningRuleProcurementOptions,
  PlanningRuleMethodOptions,
  ListPlanningRuleLinkChoices,
  type PlanningRuleDto,
  type PlanningRuleInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'planning-rules'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('manufacturing.planning-rule.create'), ctx.can('manufacturing.planning-rule.update'), ctx.can('manufacturing.planning-rule.delete')])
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
  readable(() => ctx.queries.ask(ListPlanningRuleLinkChoices, { source: 'productVariant' }))
const stockWarehouseOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListPlanningRuleLinkChoices, { source: 'stockWarehouse' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('manufacturing.planning-rule.export')])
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
  const page = await ctx.queries.ask(PagePlanningRules, { grid })
  return respond.view('manufacturing::planning-rules/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(productVariantChoices, d.variantId), optionLabel(stockWarehouseChoices, d.warehouseId), optionLabel(PlanningRuleProcurementOptions, d.procurement), optionLabel(PlanningRuleMethodOptions, d.method), num(d.minQty), num(d.multipleQty), num(d.safetyStock), d.leadDays === null ? '' : String(d.leadDays), d.active ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  variantId: string
  warehouseId: string
  procurement: string
  method: string
  fixedQty: string
  periodDays: string
  minQty: string
  multipleQty: string
  maxQty: string
  safetyStock: string
  maxStock: string
  leadDays: string
  marginDays: string
  active: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: PlanningRuleDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [productVariantChoices, stockWarehouseChoices] = await Promise.all([productVariantOptions(ctx), stockWarehouseOptions(ctx)])
  return respond.view(
    'manufacturing::planning-rules/form',
    {
      record: record ?? null,
      title: record ? __('Planlama kuralı') : __('Yeni planlama kuralı'),
      number: record ? '' : '',
      values,
      options: {
        variantId: withCurrent(productVariantChoices, values.variantId),
        warehouseId: withCurrent(stockWarehouseChoices, values.warehouseId),
        procurement: PlanningRuleProcurementOptions,
        method: PlanningRuleMethodOptions,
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

const valuesOf = (d: PlanningRuleDto): Values => ({
  variantId: d.variantId ?? '',
  warehouseId: d.warehouseId ?? '',
  procurement: d.procurement ?? '',
  method: d.method ?? '',
  fixedQty: d.fixedQty ?? '',
  periodDays: d.periodDays === null ? '' : String(d.periodDays),
  minQty: d.minQty ?? '',
  multipleQty: d.multipleQty ?? '',
  maxQty: d.maxQty ?? '',
  safetyStock: d.safetyStock ?? '',
  maxStock: d.maxStock ?? '',
  leadDays: d.leadDays === null ? '' : String(d.leadDays),
  marginDays: d.marginDays === null ? '' : String(d.marginDays),
  active: d.active ? 'true' : '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  variantId: str(ctx.body.variantId),
  warehouseId: str(ctx.body.warehouseId),
  procurement: str(ctx.body.procurement),
  method: str(ctx.body.method),
  fixedQty: str(ctx.body.fixedQty),
  periodDays: str(ctx.body.periodDays),
  minQty: str(ctx.body.minQty),
  multipleQty: str(ctx.body.multipleQty),
  maxQty: str(ctx.body.maxQty),
  safetyStock: str(ctx.body.safetyStock),
  maxStock: str(ctx.body.maxStock),
  leadDays: str(ctx.body.leadDays),
  marginDays: str(ctx.body.marginDays),
  active: flag(ctx.body.active) ? 'true' : '',
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.variantId ? { variantId: v.variantId } : {}),
    ...(v.warehouseId ? { warehouseId: v.warehouseId } : {}),
    ...(v.procurement ? { procurement: v.procurement } : {}),
    ...(v.method ? { method: v.method } : {}),
    ...(v.fixedQty ? { fixedQty: v.fixedQty } : {}),
    ...(v.periodDays ? { periodDays: Number(v.periodDays) } : {}),
    ...(v.minQty ? { minQty: v.minQty } : {}),
    ...(v.multipleQty ? { multipleQty: v.multipleQty } : {}),
    ...(v.maxQty ? { maxQty: v.maxQty } : {}),
    ...(v.safetyStock ? { safetyStock: v.safetyStock } : {}),
    ...(v.maxStock ? { maxStock: v.maxStock } : {}),
    ...(v.leadDays ? { leadDays: Number(v.leadDays) } : {}),
    ...(v.marginDays ? { marginDays: Number(v.marginDays) } : {}),
    active: v.active === 'true',
    notes: v.notes,
  }) as PlanningRuleInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  procurement: 'auto',
  method: 'lot_for_lot',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreatePlanningRule, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPlanningRule, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPlanningRule, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdatePlanningRule, {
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
  const record = await ctx.queries.ask(GetPlanningRule, { id: ctx.params.id! })
  return respond.view('manufacturing::planning-rules/delete', {
    record,
    title: __('Planlama kuralı'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeletePlanningRule, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetPlanningRule, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
