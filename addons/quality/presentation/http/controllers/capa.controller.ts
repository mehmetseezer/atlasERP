/** Kalite · DÖF kayıtları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCapa,
  DeleteCapa,
  GetCapa,
  PageCapas,
  UpdateCapa,
  AnalyzeCapa,
  ActCapa,
  VerifyCapa,
  CloseCapa,
  ReopenCapa,
  CapaMachine,
  CapaTypeOptions,
  CapaAnalysisMethodOptions,
  CapaEffectiveOptions,
  ListCapaLinkChoices,
  GetCapaCustomFields,
  CapaPanel,
  type CapaDto,
  type CapaInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'capas'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('quality.capa.create'), ctx.can('quality.capa.update'), ctx.can('quality.capa.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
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

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListCapaLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => CapaMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof CapaMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, CapaDto>>> = {
  'analyze': AnalyzeCapa,
  'act': ActCapa,
  'verify': VerifyCapa,
  'close': CloseCapa,
  'reopen': ReopenCapa,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'verify': ['checkOn'],
  'close': ['checkNote'],
  'reopen': ['checkNote'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: CapaDto): Record<string, string> => ({
  checkOn: d.checkOn ?? '',
  checkNote: d.checkNote,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: CapaDto) {
  const allowed = await Promise.all(CapaMachine.transitions.map((t) => ctx.can(`quality.capa.${t.id}`)))
  return {
    steps: processSteps(CapaMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(CapaMachine, record.status) },
    actions: CapaMachine.transitions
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
  const [canReport, canExport] = await Promise.all([ctx.can('quality.capa.report'), ctx.can('quality.capa.export')])
  return [
    ...(canReport ? [{ text: __('DÖF durumu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri */
export function capaViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = false
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'board', text: __('DÖF panosu'), icon: 'ti ti-layout-kanban' },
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
  const { definitions } = await ctx.queries.ask(GetCapaCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetCapaCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('DÖF no') },
    { value: 'subject', label: __('Konu') },
    { value: 'ownerId', label: __('Sorumlu'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageCapas, { grid })
  return respond.view('quality::capas/index', {
    canCreate,
    views: capaViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, d.subject, optionLabel(CapaTypeOptions, d.type), optionLabel(baseUserChoices, d.ownerId), dmy(d.dueOn), optionLabel(CapaAnalysisMethodOptions, d.analysisMethod), statusLabel(d.status)],
      tone: stateTone(CapaMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  subject: string
  type: string
  ownerId: string
  dueOn: string
  problem: string
  analysisMethod: string
  why1: string
  why2: string
  why3: string
  why4: string
  why5: string
  causePeople: string
  causeMethod: string
  causeMachine: string
  causeMaterial: string
  causeMeasurement: string
  causeEnvironment: string
  rootCause: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: CapaDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [baseUserChoices] = await Promise.all([baseUserOptions(ctx)])
  const open = !record || (CapaMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(CapaPanel, { capaId: record.id, status: record.status }) : []
  return respond.view(
    'quality::capas/form',
    {
      record: record ?? null,
      title: record ? record.subject : __('Yeni DÖF'),
      number: record ? record.number : '',
      values,
      options: {
        type: CapaTypeOptions,
        ownerId: withCurrent(withMe(ctx, baseUserChoices), values.ownerId),
        analysisMethod: CapaAnalysisMethodOptions,
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { checkOn: dmy(record.checkOn), effective: optionLabel(CapaEffectiveOptions, record.effective), checkNote: record.checkNote, closedOn: dmy(record.closedOn) } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === CapaMachine.initial,
      ...flow,
      panels,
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

const valuesOf = (d: CapaDto): Values => ({
  subject: d.subject,
  type: d.type ?? '',
  ownerId: d.ownerId ?? '',
  dueOn: d.dueOn ?? '',
  problem: d.problem,
  analysisMethod: d.analysisMethod ?? '',
  why1: d.why1,
  why2: d.why2,
  why3: d.why3,
  why4: d.why4,
  why5: d.why5,
  causePeople: d.causePeople,
  causeMethod: d.causeMethod,
  causeMachine: d.causeMachine,
  causeMaterial: d.causeMaterial,
  causeMeasurement: d.causeMeasurement,
  causeEnvironment: d.causeEnvironment,
  rootCause: d.rootCause,
})

const read = (ctx: HttpRequestContext): Values => ({
  subject: str(ctx.body.subject),
  type: str(ctx.body.type),
  ownerId: str(ctx.body.ownerId),
  dueOn: str(ctx.body.dueOn),
  problem: str(ctx.body.problem),
  analysisMethod: str(ctx.body.analysisMethod),
  why1: str(ctx.body.why1),
  why2: str(ctx.body.why2),
  why3: str(ctx.body.why3),
  why4: str(ctx.body.why4),
  why5: str(ctx.body.why5),
  causePeople: str(ctx.body.causePeople),
  causeMethod: str(ctx.body.causeMethod),
  causeMachine: str(ctx.body.causeMachine),
  causeMaterial: str(ctx.body.causeMaterial),
  causeMeasurement: str(ctx.body.causeMeasurement),
  causeEnvironment: str(ctx.body.causeEnvironment),
  rootCause: str(ctx.body.rootCause),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    subject: v.subject,
    ...(v.type ? { type: v.type } : {}),
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    ...(v.dueOn ? { dueOn: v.dueOn } : {}),
    problem: v.problem,
    ...(v.analysisMethod ? { analysisMethod: v.analysisMethod } : {}),
    why1: v.why1,
    why2: v.why2,
    why3: v.why3,
    why4: v.why4,
    why5: v.why5,
    causePeople: v.causePeople,
    causeMethod: v.causeMethod,
    causeMachine: v.causeMachine,
    causeMaterial: v.causeMaterial,
    causeMeasurement: v.causeMeasurement,
    causeEnvironment: v.causeEnvironment,
    rootCause: v.rootCause,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as CapaInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  type: 'corrective',
  ownerId: ctx.userId ?? '',
  analysisMethod: 'five_why',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateCapa, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCapa, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCapa, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateCapa, {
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
  const record = await ctx.queries.ask(GetCapa, { id: ctx.params.id! })
  return respond.view('quality::capas/delete', {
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
    const record = await ctx.queries.ask(GetCapa, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteCapa, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCapa, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
