/** Üretim · İş emirleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateWorkOrder,
  DeleteWorkOrder,
  GetWorkOrder,
  PageWorkOrders,
  UpdateWorkOrder,
  ReleaseWorkOrder,
  StartWorkOrder,
  HoldWorkOrder,
  ResumeWorkOrder,
  CompleteWorkOrder,
  CancelWorkOrder,
  WorkOrderMachine,
  WorkOrderSourceOptions,
  ListBoms,
  ListRoutings,
  ListWorkOrderLinkChoices,
  GetWorkOrderCustomFields,
  WorkOrderPanel,
  type WorkOrderDto,
  type WorkOrderInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { productionView, type ProductionValues } from './work-order-production.view.ts'

const PREFIX = 'work-orders'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('manufacturing.work-order.create'), ctx.can('manufacturing.work-order.update'), ctx.can('manufacturing.work-order.delete')])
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
  readable(() => ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'productVariant' }))
/** Formda yalnızca kullanımdaki normal reçeteler seçilir; listede hepsinin adı görünür. */
const bomOptions = (ctx: HttpRequestContext, selectable = false): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListBoms, {})).filter((d) => !selectable || (d.status === 'active' && d.kind === 'normal')).map((d) => ({ value: d.id, label: d.code || d.id }))
  )
const routingOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListRoutings, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const stockWarehouseOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'stockWarehouse' }))
const statusLabel = (id: string) => WorkOrderMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'release': ReleaseWorkOrder,
  'start': StartWorkOrder,
  'hold': HoldWorkOrder,
  'resume': ResumeWorkOrder,
  'complete': CompleteWorkOrder,
  'cancel': CancelWorkOrder,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: WorkOrderDto) {
  const allowed = await Promise.all(WorkOrderMachine.transitions.map((t) => ctx.can(`manufacturing.work-order.${t.id}`)))
  return {
    steps: processSteps(WorkOrderMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(WorkOrderMachine, record.status) },
    actions: WorkOrderMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          disabled: !ready,
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('manufacturing.work-order.report'), ctx.can('manufacturing.work-order.export')])
  return [
    ...(canReport ? [{ text: __('İş emri raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri */
export function workOrderViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = false
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'board', text: __('İş emri panosu'), icon: 'ti ti-layout-kanban' },
    { name: 'calendar', text: __('Üretim takvimi'), icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
  ]
}

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetWorkOrderCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetWorkOrderCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, productVariantChoices, bomChoices, routingChoices, stockWarehouseChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    productVariantOptions(ctx),
    bomOptions(ctx),
    routingOptions(ctx),
    stockWarehouseOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('İş emri no') },
    { value: 'variantId', label: __('Mamul'), options: productVariantChoices },
    { value: 'bomId', label: __('Reçete'), options: bomChoices },
    { value: 'routingId', label: __('Rota'), options: routingChoices },
    { value: 'warehouseId', label: __('Depo'), options: stockWarehouseChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageWorkOrders, { grid })
  return respond.view('manufacturing::work-orders/index', {
    canCreate,
    views: workOrderViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(productVariantChoices, d.variantId), optionLabel(bomChoices, d.bomId), optionLabel(routingChoices, d.routingId), num(d.qtyPlanned), optionLabel(stockWarehouseChoices, d.warehouseId), statusLabel(d.status)],
      tone: stateTone(WorkOrderMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  variantId: string
  bomId: string
  routingId: string
  qtyPlanned: string
  warehouseId: string
  plannedStart: string
  plannedEnd: string
  lotNo: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

const dmy = (iso: string | null) => (iso ? dateText(iso) : '–')
/** Sistemin yazdığı bilgiler; formda değiştirilmez. */
const factsOf = (d: WorkOrderDto) => [
  { label: __('Kaynak'), value: [WorkOrderSourceOptions.find((o) => o.value === d.source)?.label, d.sourceNo].filter(Boolean).join(' ') },
  { label: __('Üretilen'), value: num(d.qtyProduced) || '0' },
  { label: __('Fire'), value: num(d.qtyScrapped) || '0' },
  { label: __('Gerçekleşen başlangıç'), value: dmy(d.actualStart) },
  { label: __('Gerçekleşen bitiş'), value: dmy(d.actualEnd) },
]

async function form(
  ctx: HttpRequestContext,
  record: WorkOrderDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; given?: ProductionValues },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [productVariantChoices, bomChoices, routingChoices, stockWarehouseChoices] = await Promise.all([productVariantOptions(ctx), bomOptions(ctx, true), routingOptions(ctx), stockWarehouseOptions(ctx)])
  const open = !record || record.status === WorkOrderMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(WorkOrderPanel, { workOrderId: record.id, status: record.status }) : []
  return respond.view(
    'manufacturing::work-orders/form',
    {
      record: record ?? null,
      title: record ? optionLabel(productVariantChoices, record.variantId) || record.number : __('Yeni iş emri'),
      number: record ? record.number : '',
      values,
      options: {
        variantId: withCurrent(productVariantChoices, values.variantId),
        bomId: withCurrent(bomChoices, values.bomId),
        routingId: withCurrent(routingChoices, values.routingId),
        warehouseId: withCurrent(stockWarehouseChoices, values.warehouseId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      ...flow,
      panels,
      facts: record ? factsOf(record) : [],
      production: record ? await productionView(ctx, record, extra.given) : null,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: WorkOrderDto): Values => ({
  variantId: d.variantId ?? '',
  bomId: d.bomId ?? '',
  routingId: d.routingId ?? '',
  qtyPlanned: d.qtyPlanned ?? '',
  warehouseId: d.warehouseId ?? '',
  plannedStart: d.plannedStart ?? '',
  plannedEnd: d.plannedEnd ?? '',
  lotNo: d.lotNo,
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  variantId: str(ctx.body.variantId),
  bomId: str(ctx.body.bomId),
  routingId: str(ctx.body.routingId),
  qtyPlanned: str(ctx.body.qtyPlanned),
  warehouseId: str(ctx.body.warehouseId),
  plannedStart: str(ctx.body.plannedStart),
  plannedEnd: str(ctx.body.plannedEnd),
  lotNo: str(ctx.body.lotNo),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.variantId ? { variantId: v.variantId } : {}),
    ...(v.bomId ? { bomId: v.bomId } : {}),
    ...(v.routingId ? { routingId: v.routingId } : {}),
    ...(v.qtyPlanned ? { qtyPlanned: v.qtyPlanned } : {}),
    ...(v.warehouseId ? { warehouseId: v.warehouseId } : {}),
    ...(v.plannedStart ? { plannedStart: v.plannedStart } : {}),
    ...(v.plannedEnd ? { plannedEnd: v.plannedEnd } : {}),
    lotNo: v.lotNo,
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as WorkOrderInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  qtyPlanned: '1',
  plannedStart: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateWorkOrder, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateWorkOrder, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

/** Atölye işlemi reddedildi: kayıt, girilen değerler ve nedeniyle yeniden gösterilir. */
export const showFailure = (ctx: HttpRequestContext, record: WorkOrderDto, failure: FormFailure, given: ProductionValues) =>
  form(ctx, record, valuesOf(record), { failure, given }, 422)

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
  return respond.view('manufacturing::work-orders/delete', {
    record,
    title: record.number,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
      })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteWorkOrder, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
