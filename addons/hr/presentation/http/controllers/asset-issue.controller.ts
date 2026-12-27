/** İnsan kaynakları · Zimmetler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateAssetIssue,
  DeleteAssetIssue,
  GetAssetIssue,
  PageAssetIssues,
  UpdateAssetIssue,
  IssueAssetIssue,
  ReturnAssetIssue,
  LoseAssetIssue,
  AssetIssueMachine,
  AssetIssueCategoryOptions,
  ListEmployees,
  ListAssetIssueLinkChoices,
  GetAssetIssueCustomFields,
  type AssetIssueDto,
  type AssetIssueInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'asset-issues'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.asset-issue.create'), ctx.can('hr.asset-issue.update'), ctx.can('hr.asset-issue.delete')])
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

const employeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListAssetIssueLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => AssetIssueMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof AssetIssueMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, AssetIssueDto>>> = {
  'issue': IssueAssetIssue,
  'return': ReturnAssetIssue,
  'lose': LoseAssetIssue,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'return': ['returnedOn', 'returnCondition'],
  'lose': ['returnedOn', 'returnCondition'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: AssetIssueDto): Record<string, string> => ({
  returnedOn: d.returnedOn ?? '',
  returnCondition: d.returnCondition,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: AssetIssueDto) {
  const allowed = await Promise.all(AssetIssueMachine.transitions.map((t) => ctx.can(`hr.asset-issue.${t.id}`)))
  return {
    steps: processSteps(AssetIssueMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(AssetIssueMachine, record.status) },
    actions: AssetIssueMachine.transitions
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
  const [canReport, canExport] = await Promise.all([ctx.can('hr.asset-issue.report'), ctx.can('hr.asset-issue.export')])
  return [
    ...(canReport ? [{ text: __('Zimmet listesi'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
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
  const { definitions } = await ctx.queries.ask(GetAssetIssueCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetAssetIssueCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, employeeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    employeeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Zimmet no') },
    { value: 'employeeId', label: __('Personel'), options: employeeChoices },
    { value: 'item', label: __('Verilen eşya') },
    { value: 'serialNo', label: __('Seri no') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageAssetIssues, { grid })
  return respond.view('hr::asset-issues/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(employeeChoices, d.employeeId), d.item, optionLabel(AssetIssueCategoryOptions, d.category), d.serialNo, dmy(d.issuedOn), dmy(d.dueOn), statusLabel(d.status)],
      tone: stateTone(AssetIssueMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  item: string
  category: string
  assetRef: string
  serialNo: string
  issuedOn: string
  dueOn: string
  issueCondition: string
  issuedByUserId: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: AssetIssueDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [employeeChoices, baseUserChoices] = await Promise.all([employeeOptions(ctx), baseUserOptions(ctx)])
  const open = !record || record.status === AssetIssueMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'hr::asset-issues/form',
    {
      record: record ?? null,
      title: record ? record.item : __('Yeni zimmet'),
      number: record ? record.number : '',
      values,
      options: {
        employeeId: withCurrent(employeeChoices, values.employeeId),
        category: AssetIssueCategoryOptions,
        issuedByUserId: withCurrent(withMe(ctx, baseUserChoices), values.issuedByUserId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { returnedOn: dmy(record.returnedOn), returnCondition: record.returnCondition } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && open,
      ...flow,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        print: record && record.status !== 'draft' ? ctx.url(`${PREFIX}.print`, { id: record.id }) : '',
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: AssetIssueDto): Values => ({
  employeeId: d.employeeId ?? '',
  item: d.item,
  category: d.category ?? '',
  assetRef: d.assetRef,
  serialNo: d.serialNo,
  issuedOn: d.issuedOn ?? '',
  dueOn: d.dueOn ?? '',
  issueCondition: d.issueCondition,
  issuedByUserId: d.issuedByUserId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  item: str(ctx.body.item),
  category: str(ctx.body.category),
  assetRef: str(ctx.body.assetRef),
  serialNo: str(ctx.body.serialNo),
  issuedOn: str(ctx.body.issuedOn),
  dueOn: str(ctx.body.dueOn),
  issueCondition: str(ctx.body.issueCondition),
  issuedByUserId: str(ctx.body.issuedByUserId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    item: v.item,
    ...(v.category ? { category: v.category } : {}),
    assetRef: v.assetRef,
    serialNo: v.serialNo,
    ...(v.issuedOn ? { issuedOn: v.issuedOn } : {}),
    ...(v.dueOn ? { dueOn: v.dueOn } : {}),
    issueCondition: v.issueCondition,
    ...(v.issuedByUserId ? { issuedByUserId: v.issuedByUserId } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as AssetIssueInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  employeeId: str(ctx.query.employeeId),
  category: 'computer',
  issuedOn: localDate(new Date()),
  issuedByUserId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateAssetIssue, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAssetIssue, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAssetIssue, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateAssetIssue, {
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
  const record = await ctx.queries.ask(GetAssetIssue, { id: ctx.params.id! })
  return respond.view('hr::asset-issues/delete', {
    record,
    title: record.item,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetAssetIssue, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteAssetIssue, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetAssetIssue, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
