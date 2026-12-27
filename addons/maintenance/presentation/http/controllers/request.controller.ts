/** Bakım · Arıza bildirimleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateRequest,
  DeleteRequest,
  GetRequest,
  PageRequests,
  UpdateRequest,
  AcceptRequest,
  RejectRequest,
  RequestMachine,
  RequestPriorityOptions,
  ListEquipmentList,
  ListFailureCodes,
  ListWorkOrders,
  ListRequestLinkChoices,
  type RequestDto,
  type RequestInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'requests'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('maintenance.request.create'), ctx.can('maintenance.request.update'), ctx.can('maintenance.request.delete')])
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

const equipmentOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEquipmentList, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const failureCodeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListFailureCodes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListRequestLinkChoices, { source: 'baseUser' }))
const workOrderOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListWorkOrders, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const statusLabel = (id: string) => RequestMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof RequestMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, RequestDto>>> = {
  'accept': AcceptRequest,
  'reject': RejectRequest,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'reject': ['rejectReason'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: RequestDto): Record<string, string> => ({
  rejectReason: d.rejectReason,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: RequestDto) {
  const allowed = await Promise.all(RequestMachine.transitions.map((t) => ctx.can(`maintenance.request.${t.id}`)))
  return {
    steps: processSteps(RequestMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(RequestMachine, record.status) },
    actions: RequestMachine.transitions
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
  const [canReport, canExport] = await Promise.all([ctx.can('maintenance.request.report'), ctx.can('maintenance.request.export')])
  return [
    ...(canReport ? [{ text: __('Arıza analizi'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, equipmentChoices, failureCodeChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    equipmentOptions(ctx),
    failureCodeOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Bildirim no') },
    { value: 'equipmentId', label: __('Ekipman'), options: equipmentChoices },
    { value: 'failureCodeId', label: __('Arıza kodu'), options: failureCodeChoices },
    { value: 'reportedById', label: __('Bildiren'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageRequests, { grid })
  return respond.view('maintenance::requests/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(equipmentChoices, d.equipmentId), d.equipmentStopped ? __('Evet') : __('Hayır'), optionLabel(RequestPriorityOptions, d.priority), optionLabel(failureCodeChoices, d.failureCodeId), optionLabel(baseUserChoices, d.reportedById), statusLabel(d.status)],
      tone: stateTone(RequestMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  equipmentId: string
  description: string
  equipmentStopped: string
  priority: string
  failureCodeId: string
  reportedById: string
}

async function form(
  ctx: HttpRequestContext,
  record: RequestDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [equipmentChoices, failureCodeChoices, baseUserChoices, workOrderChoices] = await Promise.all([equipmentOptions(ctx), failureCodeOptions(ctx), baseUserOptions(ctx), workOrderOptions(ctx)])
  const open = !record || record.status === RequestMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'maintenance::requests/form',
    {
      record: record ?? null,
      title: record ? optionLabel(equipmentChoices, record.equipmentId) || __('Arıza bildirimi') : __('Yeni arıza bildirimi'),
      number: record ? record.number : '',
      values,
      options: {
        equipmentId: withCurrent(equipmentChoices, values.equipmentId),
        priority: RequestPriorityOptions,
        failureCodeId: withCurrent(failureCodeChoices, values.failureCodeId),
        reportedById: withCurrent(withMe(ctx, baseUserChoices), values.reportedById),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { workOrderId: optionLabel(workOrderChoices, record.workOrderId), rejectReason: record.rejectReason } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && open,
      ...flow,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        workOrder: record?.workOrderId && (await ctx.can('maintenance.work-order.read')) ? ctx.url('work-orders.show', { id: record.workOrderId }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: RequestDto): Values => ({
  equipmentId: d.equipmentId ?? '',
  description: d.description,
  equipmentStopped: d.equipmentStopped ? 'true' : '',
  priority: d.priority ?? '',
  failureCodeId: d.failureCodeId ?? '',
  reportedById: d.reportedById ?? '',
})

const read = (ctx: HttpRequestContext): Values => ({
  equipmentId: str(ctx.body.equipmentId),
  description: str(ctx.body.description),
  equipmentStopped: flag(ctx.body.equipmentStopped) ? 'true' : '',
  priority: str(ctx.body.priority),
  failureCodeId: str(ctx.body.failureCodeId),
  reportedById: str(ctx.body.reportedById),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.equipmentId ? { equipmentId: v.equipmentId } : {}),
    description: v.description,
    equipmentStopped: v.equipmentStopped === 'true',
    ...(v.priority ? { priority: v.priority } : {}),
    ...(v.failureCodeId ? { failureCodeId: v.failureCodeId } : {}),
    ...(v.reportedById ? { reportedById: v.reportedById } : {}),
  }) as RequestInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  equipmentStopped: '',
  priority: 'normal',
  reportedById: ctx.userId ?? '',
  equipmentId: str(ctx.query.equipmentId),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateRequest, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRequest, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRequest, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateRequest, {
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
  const record = await ctx.queries.ask(GetRequest, { id: ctx.params.id! })
  return respond.view('maintenance::requests/delete', {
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
    const record = await ctx.queries.ask(GetRequest, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteRequest, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetRequest, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
