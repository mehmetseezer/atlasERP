/** Kalite · Muayeneler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateInspection,
  DeleteInspection,
  GetInspection,
  PageInspections,
  UpdateInspection,
  StartInspection,
  AcceptInspection,
  DeviateInspection,
  RejectInspection,
  CancelInspection,
  InspectionMachine,
  InspectionTriggerOptions,
  ListPlans,
  ListInspectionLinkChoices,
  GetInspectionCustomFields,
  InspectionPanel,
  type InspectionDto,
  type InspectionInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { outsideOptions } from '../outside.ts'
import { sheetView } from './inspection-sheet.view.ts'

const PREFIX = 'inspections'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('quality.inspection.create'), ctx.can('quality.inspection.update'), ctx.can('quality.inspection.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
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

const planOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListPlans, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
export const productVariantOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListInspectionLinkChoices, { source: 'productVariant' }))
export const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListInspectionLinkChoices, { source: 'contactsPartner' }))
export const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListInspectionLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => InspectionMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof InspectionMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, InspectionDto>>> = {
  'start': StartInspection,
  'accept': AcceptInspection,
  'deviate': DeviateInspection,
  'reject': RejectInspection,
  'cancel': CancelInspection,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'deviate': ['decisionNote'],
  'reject': ['qtyRejected', 'rejectedSerials', 'decisionNote'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: InspectionDto): Record<string, string> => ({
  decisionNote: d.decisionNote,
  qtyRejected: d.qtyRejected ?? '',
  rejectedSerials: d.rejectedSerials,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: InspectionDto) {
  const allowed = await Promise.all(InspectionMachine.transitions.map((t) => ctx.can(`quality.inspection.${t.id}`)))
  return {
    steps: processSteps(InspectionMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(InspectionMachine, record.status) },
    actions: InspectionMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          ask: t.id in ASKS,
          disabled: !ready,
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('quality.inspection.report'), ctx.can('quality.inspection.export')])
  return [
    ...(canReport ? [{ text: __('Muayene sonuçları'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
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
  const { definitions } = await ctx.queries.ask(GetInspectionCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetInspectionCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, planChoices, productVariantChoices, contactsPartnerChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    planOptions(ctx),
    productVariantOptions(ctx),
    contactsPartnerOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Muayene no') },
    { value: 'planId', label: __('Kontrol planı'), options: planChoices },
    { value: 'variantId', label: __('Ürün'), options: productVariantChoices },
    { value: 'lotNo', label: __('Lot no') },
    { value: 'supplierId', label: __('Tedarikçi'), options: contactsPartnerChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageInspections, { grid })
  return respond.view('quality::inspections/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(planChoices, d.planId), optionLabel(productVariantChoices, d.variantId), d.lotNo, num(d.qtyReceived), optionLabel(contactsPartnerChoices, d.supplierId), statusLabel(d.status)],
      tone: stateTone(InspectionMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  planId: string
  variantId: string
  lotNo: string
  qtyReceived: string
  supplierId: string
  warehouseId: string
  inspectorId: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: InspectionDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> }; typed?: Readonly<Record<string, unknown>> },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [planChoices, productVariantChoices, contactsPartnerChoices, baseUserChoices] = await Promise.all([planOptions(ctx), productVariantOptions(ctx), contactsPartnerOptions(ctx), baseUserOptions(ctx)])
  const warehouses = await outsideOptions(ctx, 'warehouse', values.warehouseId)
  const open = !record || (InspectionMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(InspectionPanel, { inspectionId: record.id, status: record.status }) : []
  return respond.view(
    'quality::inspections/form',
    {
      record: record ?? null,
      title: record ? optionLabel(productVariantChoices, record.variantId) || record.number : __('Yeni muayene'),
      number: record ? record.number : '',
      values,
      options: {
        planId: withCurrent(planChoices, values.planId),
        variantId: withCurrent(productVariantChoices, values.variantId),
        supplierId: withCurrent(contactsPartnerChoices, values.supplierId),
        inspectorId: withCurrent(baseUserChoices, values.inspectorId),
        warehouseId: warehouses,
      },
      locked: !!record && isLocked(record),
      sheet: record ? await sheetView(ctx, record, extra.typed) : null,
      editable: record ? canUpdate && open : canCreate,
      system: record ? { trigger: optionLabel(InspectionTriggerOptions, record.trigger), sourceNo: record.sourceNo, blocksShipment: record.blocksShipment ? __('Evet') : __('Hayır'), held: record.held ? __('Evet') : __('Hayır'), serials: record.serials, sampleSize: record.sampleSize === null ? '' : String(record.sampleSize), acceptNumber: record.acceptNumber === null ? '' : String(record.acceptNumber), qtyAccepted: num(record.qtyAccepted), qtyRejected: num(record.qtyRejected), rejectedSerials: record.rejectedSerials, decidedOn: dmy(record.decidedOn), decisionNote: record.decisionNote } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === InspectionMachine.initial && !isLocked(record),
      ...flow,
      panels,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        print: record ? ctx.url(`${PREFIX}.print`, { id: record.id }) : '',
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: InspectionDto): Values => ({
  planId: d.planId ?? '',
  variantId: d.variantId ?? '',
  lotNo: d.lotNo,
  qtyReceived: d.qtyReceived ?? '',
  supplierId: d.supplierId ?? '',
  warehouseId: d.warehouseId,
  inspectorId: d.inspectorId ?? '',
  notes: d.notes,
})

/** Belgeden açılan ya da karantinadaki muayenenin malı değişmez; formda kapalı alanların değeri kayıttan alınır. */
const isLocked = (d: InspectionDto) => d.sourceType !== '' || d.held
const lockedValues = (d: InspectionDto): Partial<Values> => {
  if (!isLocked(d)) return {}
  const { planId, variantId, lotNo, qtyReceived, supplierId, warehouseId } = valuesOf(d)
  return { planId, variantId, lotNo, qtyReceived, supplierId, warehouseId }
}

/** Ölçüm ve karantina formlarının hatası kayıt ekranında gösterilir; girilen ölçümler korunur. */
export const showFailure = (ctx: HttpRequestContext, record: InspectionDto, failure: FormFailure, typed?: Readonly<Record<string, unknown>>) =>
  form(ctx, record, valuesOf(record), { failure, ...(typed ? { typed } : {}) }, 422)

const read = (ctx: HttpRequestContext): Values => ({
  planId: str(ctx.body.planId),
  variantId: str(ctx.body.variantId),
  lotNo: str(ctx.body.lotNo),
  qtyReceived: str(ctx.body.qtyReceived),
  supplierId: str(ctx.body.supplierId),
  warehouseId: str(ctx.body.warehouseId),
  inspectorId: str(ctx.body.inspectorId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.planId ? { planId: v.planId } : {}),
    ...(v.variantId ? { variantId: v.variantId } : {}),
    lotNo: v.lotNo,
    ...(v.qtyReceived ? { qtyReceived: v.qtyReceived } : {}),
    ...(v.supplierId ? { supplierId: v.supplierId } : {}),
    warehouseId: v.warehouseId,
    ...(v.inspectorId ? { inspectorId: v.inspectorId } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as InspectionInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateInspection, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetInspection, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetInspection, { id: ctx.params.id! })
  const v = { ...read(ctx), ...lockedValues(record), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateInspection, {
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
  const record = await ctx.queries.ask(GetInspection, { id: ctx.params.id! })
  return respond.view('quality::inspections/delete', {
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
    const record = await ctx.queries.ask(GetInspection, { id: ctx.params.id! })
    const asked = ASKS[transition] && Object.fromEntries(ASKS[transition].map((name) => [name, str(ctx.body[name])]))
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
        ...asked,
      })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error), ...(asked ? { asking: { id: transition, values: asked } } : {}) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteInspection, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetInspection, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
