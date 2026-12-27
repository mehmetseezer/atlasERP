/** Kalite · Kontrol planları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreatePlan,
  DeletePlan,
  GetPlan,
  PagePlans,
  GetPlanDefaults,
  UpdatePlan,
  PlanTriggerOptions,
  PlanSamplingOptions,
  ListAqlTables,
  ListPlanLinkChoices,
  GetPlanCustomFields,
  PlanPanel,
  type PlanDetailDto,
  type PlanDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './plan-line.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { outsideOptions } from '../outside.ts'

const PREFIX = 'plans'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('quality.plan.create'), ctx.can('quality.plan.update'), ctx.can('quality.plan.delete')])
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

const productProductOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'productProduct' }))
const productCategoryOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'productCategory' }))
const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'contactsPartner' }))
const aqlTableOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListAqlTables, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('quality.plan.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetPlanCustomFields, {})
  if (!definitions.length) return undefined
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  return Object.fromEntries(
    definitions.map((d) => {
      const raw = body[d.code]
      if (d.type === 'multiselect') return [d.code, Array.isArray(raw) ? raw : raw ? [raw] : []]
      return [d.code, Array.isArray(raw) ? raw.at(-1) : (raw ?? null)]
    })
  )
}

async function customSection(ctx: HttpRequestContext, id: string | undefined, given: Record<string, unknown> | undefined, failure: FormFailure | undefined) {
  const { definitions, values } = await ctx.queries.ask(GetPlanCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, productProductChoices, productCategoryChoices, contactsPartnerChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    productProductOptions(ctx),
    productCategoryOptions(ctx),
    contactsPartnerOptions(ctx),
  ])
  const fields = [
    { value: 'code', label: __('Kod') },
    { value: 'name', label: __('Ad') },
    { value: 'productId', label: __('Ürün'), options: productProductChoices },
    { value: 'categoryId', label: __('Ürün kategorisi'), options: productCategoryChoices },
    { value: 'supplierId', label: __('Tedarikçi'), options: contactsPartnerChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PagePlans, { grid })
  return respond.view('quality::plans/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, d.name, optionLabel(PlanTriggerOptions, d.trigger), optionLabel(productProductChoices, d.productId), optionLabel(productCategoryChoices, d.categoryId), optionLabel(contactsPartnerChoices, d.supplierId)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  trigger: string
  productId: string
  categoryId: string
  supplierId: string
  workcenterId: string
  sampling: string
  sampleValue: string
  aqlTableId: string
  blocksShipment: string
  inspectorId: string
  rejectNotifyId: string
  certificateNo: string
  notes: string
  active: string
  lines: LineValues[]
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: PlanDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [productProductChoices, productCategoryChoices, contactsPartnerChoices, aqlTableChoices, baseUserChoices] = await Promise.all([productProductOptions(ctx), productCategoryOptions(ctx), contactsPartnerOptions(ctx), aqlTableOptions(ctx), baseUserOptions(ctx)])
  const editable = record ? canUpdate : canCreate
  const workcenters = await outsideOptions(ctx, 'workcenter', values.workcenterId)
  const panels = record ? await ctx.panels(PlanPanel, { planId: record.id }) : []
  return respond.view(
    'quality::plans/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni kontrol planı'),
      number: record ? record.code : '',
      values,
      options: {
        trigger: PlanTriggerOptions,
        workcenterId: workcenters,
        productId: withCurrent(productProductChoices, values.productId),
        categoryId: withCurrent(productCategoryChoices, values.categoryId),
        supplierId: withCurrent(contactsPartnerChoices, values.supplierId),
        sampling: PlanSamplingOptions,
        aqlTableId: withCurrent(aqlTableChoices, values.aqlTableId),
        inspectorId: withCurrent(baseUserChoices, values.inspectorId),
        rejectNotifyId: withCurrent(baseUserChoices, values.rejectNotifyId),
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
      deletable: !!record && canDelete,
      panels,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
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

const valuesOf = (d: PlanDetailDto): Values => ({
  code: d.code,
  name: d.name,
  trigger: d.trigger ?? '',
  productId: d.productId ?? '',
  categoryId: d.categoryId ?? '',
  supplierId: d.supplierId ?? '',
  workcenterId: d.workcenterId,
  sampling: d.sampling ?? '',
  sampleValue: d.sampleValue ?? '',
  aqlTableId: d.aqlTableId ?? '',
  blocksShipment: d.blocksShipment ? 'true' : '',
  inspectorId: d.inspectorId ?? '',
  rejectNotifyId: d.rejectNotifyId ?? '',
  certificateNo: d.certificateNo,
  notes: d.notes,
  active: d.active ? 'true' : '',
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  trigger: str(ctx.body.trigger),
  productId: str(ctx.body.productId),
  categoryId: str(ctx.body.categoryId),
  supplierId: str(ctx.body.supplierId),
  workcenterId: str(ctx.body.workcenterId),
  sampling: str(ctx.body.sampling),
  sampleValue: str(ctx.body.sampleValue),
  aqlTableId: str(ctx.body.aqlTableId),
  blocksShipment: flag(ctx.body.blocksShipment) ? 'true' : '',
  inspectorId: str(ctx.body.inspectorId),
  rejectNotifyId: str(ctx.body.rejectNotifyId),
  certificateNo: str(ctx.body.certificateNo),
  notes: str(ctx.body.notes),
  active: flag(ctx.body.active) ? 'true' : '',
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    ...(v.trigger ? { trigger: v.trigger } : {}),
    ...(v.productId ? { productId: v.productId } : {}),
    ...(v.categoryId ? { categoryId: v.categoryId } : {}),
    ...(v.supplierId ? { supplierId: v.supplierId } : {}),
    workcenterId: v.workcenterId,
    ...(v.sampling ? { sampling: v.sampling } : {}),
    ...(v.sampleValue ? { sampleValue: v.sampleValue } : {}),
    ...(v.aqlTableId ? { aqlTableId: v.aqlTableId } : {}),
    blocksShipment: v.blocksShipment === 'true',
    ...(v.inspectorId ? { inspectorId: v.inspectorId } : {}),
    ...(v.rejectNotifyId ? { rejectNotifyId: v.rejectNotifyId } : {}),
    certificateNo: v.certificateNo,
    notes: v.notes,
    active: v.active === 'true',
    lines: lineInputs(v.lines),
    ...(v.custom ? { custom: v.custom } : {}),
  }) as PlanDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = async (ctx: HttpRequestContext): Promise<Partial<Values>> => {
  const { defaultSampling, blockShipment } = await ctx.queries.ask(GetPlanDefaults, {})
  return {
    trigger: 'receipt',
    sampling: defaultSampling,
    ...(defaultSampling === 'fixed' ? { sampleValue: '5' } : {}),
    blocksShipment: blockShipment ? 'true' : '',
    active: 'true',
  }
}

export const create = async (ctx: HttpRequestContext) => form(ctx, undefined, await defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreatePlan, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdatePlan, {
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
  const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
  return respond.view('quality::plans/delete', {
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
    await ctx.commands.dispatch(DeletePlan, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
