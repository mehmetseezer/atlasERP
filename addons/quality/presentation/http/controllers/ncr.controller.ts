/** Kalite · Uygunsuzluklar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateNcr,
  DeleteNcr,
  GetNcr,
  PageNcrs,
  UpdateNcr,
  ReviewNcr,
  DispositionNcr,
  CloseNcr,
  NcrMachine,
  NcrSourceTypeOptions,
  NcrSeverityOptions,
  NcrDispositionOptions,
  ListNcrTypes,
  ListCapas,
  ListInspections,
  ListNcrLinkChoices,
  GetNcrCustomFields,
  type NcrDto,
  type NcrInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { outsideOptions } from '../outside.ts'
import { goodsView } from './ncr-goods.view.ts'

const PREFIX = 'ncrs'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('quality.ncr.create'), ctx.can('quality.ncr.update'), ctx.can('quality.ncr.delete')])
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

const ncrTypeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListNcrTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const productVariantOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListNcrLinkChoices, { source: 'productVariant' }))
const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListNcrLinkChoices, { source: 'contactsPartner' }))
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListNcrLinkChoices, { source: 'baseUser' }))
const capaOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCapas, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const inspectionOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListInspections, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const statusLabel = (id: string) => NcrMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof NcrMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, NcrDto>>> = {
  'review': ReviewNcr,
  'disposition': DispositionNcr,
  'close': CloseNcr,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'disposition': ['disposition', 'dispositionNote'],
  'close': ['cost'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: NcrDto): Record<string, string> => ({
  disposition: d.disposition ?? '',
  dispositionNote: d.dispositionNote,
  cost: d.cost ?? '',
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: NcrDto) {
  const allowed = await Promise.all(NcrMachine.transitions.map((t) => ctx.can(`quality.ncr.${t.id}`)))
  return {
    steps: processSteps(NcrMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(NcrMachine, record.status) },
    actions: NcrMachine.transitions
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
  const [canReport, canExport] = await Promise.all([ctx.can('quality.ncr.report'), ctx.can('quality.ncr.export')])
  return [
    ...(canReport ? [{ text: __('Uygunsuzluk maliyeti ve Pareto'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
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
  const { definitions } = await ctx.queries.ask(GetNcrCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetNcrCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, ncrTypeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    ncrTypeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Uygunsuzluk no') },
    { value: 'subject', label: __('Konu') },
    { value: 'sourceRef', label: __('Kaynak belge') },
    { value: 'typeId', label: __('Uygunsuzluk türü'), options: ncrTypeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageNcrs, { grid })
  return respond.view('quality::ncrs/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, d.subject, optionLabel(NcrSourceTypeOptions, d.sourceType), d.sourceRef, optionLabel(ncrTypeChoices, d.typeId), optionLabel(NcrSeverityOptions, d.severity), statusLabel(d.status)],
      tone: stateTone(NcrMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  subject: string
  sourceType: string
  sourceRef: string
  typeId: string
  severity: string
  variantId: string
  lotNo: string
  qty: string
  supplierId: string
  customerId: string
  responsibleId: string
  capaId: string
  description: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: NcrDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [ncrTypeChoices, productVariantChoices, contactsPartnerChoices, baseUserChoices, capaChoices, inspectionChoices] = await Promise.all([ncrTypeOptions(ctx), productVariantOptions(ctx), contactsPartnerOptions(ctx), baseUserOptions(ctx), capaOptions(ctx), inspectionOptions(ctx)])
  const warehouses = await outsideOptions(ctx, 'warehouse', record?.warehouseId)
  const open = !record || (NcrMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'quality::ncrs/form',
    {
      record: record ?? null,
      title: record ? record.subject : __('Yeni uygunsuzluk'),
      number: record ? record.number : '',
      values,
      options: {
        sourceType: NcrSourceTypeOptions,
        typeId: withCurrent(ncrTypeChoices, values.typeId),
        severity: NcrSeverityOptions,
        variantId: withCurrent(productVariantChoices, values.variantId),
        supplierId: withCurrent(contactsPartnerChoices, values.supplierId),
        customerId: withCurrent(contactsPartnerChoices, values.customerId),
        responsibleId: withCurrent(baseUserChoices, values.responsibleId),
        capaId: withCurrent(capaChoices, values.capaId),
        disposition: NcrDispositionOptions,
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { inspectionId: optionLabel(inspectionChoices, record.inspectionId), warehouseId: optionLabel(warehouses ?? [], record.warehouseId), held: record.held ? __('Evet') : __('Hayır'), serials: record.serials, disposition: optionLabel(NcrDispositionOptions, record.disposition), dispositionNote: record.dispositionNote, cost: money(record.cost), closedOn: dmy(record.closedOn) } : {},
      locked: !!record && isLocked(record),
      goods: record ? await goodsView(ctx, record, warehouses) : null,
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === NcrMachine.initial && !isLocked(record),
      ...flow,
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

const valuesOf = (d: NcrDto): Values => ({
  subject: d.subject,
  sourceType: d.sourceType ?? '',
  sourceRef: d.sourceRef,
  typeId: d.typeId ?? '',
  severity: d.severity ?? '',
  variantId: d.variantId ?? '',
  lotNo: d.lotNo,
  qty: d.qty ?? '',
  supplierId: d.supplierId ?? '',
  customerId: d.customerId ?? '',
  responsibleId: d.responsibleId ?? '',
  capaId: d.capaId ?? '',
  description: d.description,
})

/** Muayeneden gelen ya da karantinadaki malın bilgisi değişmez; formda kapalı alanların değeri kayıttan alınır. */
const isLocked = (d: NcrDto) => d.inspectionId !== null || d.held
const lockedValues = (d: NcrDto): Partial<Values> => {
  if (!isLocked(d)) return {}
  const { sourceType, sourceRef, variantId, lotNo, qty, supplierId } = valuesOf(d)
  return { sourceType, sourceRef, variantId, lotNo, qty, supplierId }
}

/** Karantina ve DÖF formlarının hatası kayıt ekranında gösterilir. */
export const showFailure = (ctx: HttpRequestContext, record: NcrDto, failure: FormFailure) => form(ctx, record, valuesOf(record), { failure }, 422)

const read = (ctx: HttpRequestContext): Values => ({
  subject: str(ctx.body.subject),
  sourceType: str(ctx.body.sourceType),
  sourceRef: str(ctx.body.sourceRef),
  typeId: str(ctx.body.typeId),
  severity: str(ctx.body.severity),
  variantId: str(ctx.body.variantId),
  lotNo: str(ctx.body.lotNo),
  qty: str(ctx.body.qty),
  supplierId: str(ctx.body.supplierId),
  customerId: str(ctx.body.customerId),
  responsibleId: str(ctx.body.responsibleId),
  capaId: str(ctx.body.capaId),
  description: str(ctx.body.description),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    subject: v.subject,
    ...(v.sourceType ? { sourceType: v.sourceType } : {}),
    sourceRef: v.sourceRef,
    ...(v.typeId ? { typeId: v.typeId } : {}),
    ...(v.severity ? { severity: v.severity } : {}),
    ...(v.variantId ? { variantId: v.variantId } : {}),
    lotNo: v.lotNo,
    ...(v.qty ? { qty: v.qty } : {}),
    ...(v.supplierId ? { supplierId: v.supplierId } : {}),
    ...(v.customerId ? { customerId: v.customerId } : {}),
    ...(v.responsibleId ? { responsibleId: v.responsibleId } : {}),
    ...(v.capaId ? { capaId: v.capaId } : {}),
    description: v.description,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as NcrInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  sourceType: 'internal',
  severity: 'major',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateNcr, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetNcr, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetNcr, { id: ctx.params.id! })
  const v = { ...read(ctx), ...lockedValues(record), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateNcr, {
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
  const record = await ctx.queries.ask(GetNcr, { id: ctx.params.id! })
  return respond.view('quality::ncrs/delete', {
    record,
    title: record.subject,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetNcr, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteNcr, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetNcr, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
