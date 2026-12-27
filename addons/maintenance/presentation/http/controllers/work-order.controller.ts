/** Bakım · Bakım iş emirleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateWorkOrder,
  DeleteWorkOrder,
  GetWorkOrder,
  PageWorkOrders,
  UpdateWorkOrder,
  ScheduleWorkOrder,
  StartWorkOrder,
  WaitWorkOrder,
  ResumeWorkOrder,
  CompleteWorkOrder,
  VerifyWorkOrder,
  CancelWorkOrder,
  WorkOrderMachine,
  WorkOrderTypeOptions,
  WorkOrderPriorityOptions,
  ListEquipmentList,
  ListFailureCodes,
  ListTeams,
  ListChecklists,
  ListPlans,
  ListWorkOrders,
  ListWorkOrderLinkChoices,
  HasVerifyStep,
  GetWorkOrderCustomFields,
  WorkOrderPanel,
  type WorkOrderDto,
  type WorkOrderInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { duration, moment } from '../outside.ts'
import { executionView } from './work-order-execution.view.ts'

const PREFIX = 'work-orders'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('maintenance.work-order.create'), ctx.can('maintenance.work-order.update'), ctx.can('maintenance.work-order.delete')])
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
const teamOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListWorkOrderLinkChoices, { source: 'baseUser' }))
const checklistOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListChecklists, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const planOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListPlans, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const workOrderOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListWorkOrders, {})).map((d) => ({ value: d.id, label: [d.number, d.subject].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => WorkOrderMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof WorkOrderMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, WorkOrderDto>>> = {
  'schedule': ScheduleWorkOrder,
  'start': StartWorkOrder,
  'wait': WaitWorkOrder,
  'resume': ResumeWorkOrder,
  'complete': CompleteWorkOrder,
  'verify': VerifyWorkOrder,
  'cancel': CancelWorkOrder,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'complete': ['resolution', 'rootCause'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: WorkOrderDto): Record<string, string> => ({
  resolution: d.resolution,
  rootCause: d.rootCause,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: WorkOrderDto) {
  const [verifyStep, ...allowed] = await Promise.all([ctx.queries.ask(HasVerifyStep, {}), ...WorkOrderMachine.transitions.map((t) => ctx.can(`maintenance.work-order.${t.id}`))])
  return {
    steps: processSteps(WorkOrderMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(WorkOrderMachine, record.status) },
    actions: WorkOrderMachine.transitions
      // Doğrulama ayarda kapalıysa düğmesi de görünmez.
      .filter((t, i) => allowed[i] && (t.id !== 'verify' || verifyStep))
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
  const [canReport, canExport] = await Promise.all([ctx.can('maintenance.work-order.report'), ctx.can('maintenance.work-order.export')])
  return [
    ...(canReport ? [{ text: __('Bakım maliyeti ve duruş'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri; pano ve takvimde "yalnızca benimkiler" süzgeci (listede görünüm seçicidedir) */
export function workOrderViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'board', text: __('Bakım panosu'), icon: 'ti ti-layout-kanban' },
    { name: 'calendar', text: __('Bakım takvimi'), icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    ...(current === 'index' ? [] : [{ text: mine ? __('Tümünü göster') : __('Yalnızca benimkiler'), icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }]),
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const workOrderMine = <T extends { readonly technicianId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.technicianId === ctx.userId) : rows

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
  const [[canCreate], reports, equipmentChoices, failureCodeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    equipmentOptions(ctx),
    failureCodeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('İş emri no') },
    { value: 'subject', label: __('Konu') },
    { value: 'equipmentId', label: __('Ekipman'), options: equipmentChoices },
    { value: 'failureCodeId', label: __('Arıza kodu'), options: failureCodeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageWorkOrders, { grid })
  return respond.view('maintenance::work-orders/index', {
    canCreate,
    views: workOrderViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, d.subject, optionLabel(equipmentChoices, d.equipmentId), optionLabel(WorkOrderTypeOptions, d.type), optionLabel(WorkOrderPriorityOptions, d.priority), optionLabel(failureCodeChoices, d.failureCodeId), statusLabel(d.status)],
      tone: stateTone(WorkOrderMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  subject: string
  equipmentId: string
  type: string
  priority: string
  failureCodeId: string
  teamId: string
  technicianId: string
  plannedStart: string
  plannedEnd: string
  estimatedMinutes: string
  checklistId: string
  stopsEquipment: string
  description: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: WorkOrderDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [equipmentChoices, failureCodeChoices, teamChoices, baseUserChoices, checklistChoices, planChoices, workOrderChoices] = await Promise.all([equipmentOptions(ctx), failureCodeOptions(ctx), teamOptions(ctx), baseUserOptions(ctx), checklistOptions(ctx), planOptions(ctx), workOrderOptions(ctx)])
  const open = !record || (WorkOrderMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(WorkOrderPanel, { workOrderId: record.id, status: record.status }) : []
  return respond.view(
    'maintenance::work-orders/form',
    {
      record: record ?? null,
      title: record ? record.subject : __('Yeni bakım iş emri'),
      number: record ? record.number : '',
      values,
      options: {
        equipmentId: withCurrent(equipmentChoices, values.equipmentId),
        type: WorkOrderTypeOptions,
        priority: WorkOrderPriorityOptions,
        failureCodeId: withCurrent(failureCodeChoices, values.failureCodeId),
        teamId: withCurrent(teamChoices, values.teamId),
        technicianId: withCurrent(withMe(ctx, baseUserChoices), values.technicianId),
        checklistId: withCurrent(checklistChoices, values.checklistId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { planId: optionLabel(planChoices, record.planId), dueOn: dmy(record.dueOn), sourceId: optionLabel(workOrderChoices, record.sourceId), actualStart: moment(record.actualStart), actualEnd: moment(record.actualEnd), downtimeMinutes: duration(record.downtimeMinutes), laborMinutes: duration(record.laborMinutes), laborCost: money(record.laborCost), partsCost: money(record.partsCost), rootCause: record.rootCause, resolution: record.resolution } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === WorkOrderMachine.initial,
      ...flow,
      panels,
      execution: record ? await executionView(ctx, record) : null,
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
  subject: d.subject,
  equipmentId: d.equipmentId ?? '',
  type: d.type ?? '',
  priority: d.priority ?? '',
  failureCodeId: d.failureCodeId ?? '',
  teamId: d.teamId ?? '',
  technicianId: d.technicianId ?? '',
  plannedStart: d.plannedStart ?? '',
  plannedEnd: d.plannedEnd ?? '',
  estimatedMinutes: d.estimatedMinutes === null ? '' : String(d.estimatedMinutes),
  checklistId: d.checklistId ?? '',
  stopsEquipment: d.stopsEquipment ? 'true' : '',
  description: d.description,
})

const read = (ctx: HttpRequestContext): Values => ({
  subject: str(ctx.body.subject),
  equipmentId: str(ctx.body.equipmentId),
  type: str(ctx.body.type),
  priority: str(ctx.body.priority),
  failureCodeId: str(ctx.body.failureCodeId),
  teamId: str(ctx.body.teamId),
  technicianId: str(ctx.body.technicianId),
  plannedStart: str(ctx.body.plannedStart),
  plannedEnd: str(ctx.body.plannedEnd),
  estimatedMinutes: str(ctx.body.estimatedMinutes),
  checklistId: str(ctx.body.checklistId),
  stopsEquipment: flag(ctx.body.stopsEquipment) ? 'true' : '',
  description: str(ctx.body.description),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    subject: v.subject,
    ...(v.equipmentId ? { equipmentId: v.equipmentId } : {}),
    ...(v.type ? { type: v.type } : {}),
    ...(v.priority ? { priority: v.priority } : {}),
    ...(v.failureCodeId ? { failureCodeId: v.failureCodeId } : {}),
    ...(v.teamId ? { teamId: v.teamId } : {}),
    ...(v.technicianId ? { technicianId: v.technicianId } : {}),
    ...(v.plannedStart ? { plannedStart: v.plannedStart } : {}),
    ...(v.plannedEnd ? { plannedEnd: v.plannedEnd } : {}),
    ...(v.estimatedMinutes ? { estimatedMinutes: Number(v.estimatedMinutes) } : {}),
    ...(v.checklistId ? { checklistId: v.checklistId } : {}),
    stopsEquipment: v.stopsEquipment === 'true',
    description: v.description,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as WorkOrderInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  type: 'corrective',
  priority: 'normal',
  plannedStart: localDate(new Date()),
  stopsEquipment: 'true',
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

/** Uygulama formlarının hatası kayıt ekranında gösterilir. */
export const showFailure = (ctx: HttpRequestContext, record: WorkOrderDto, failure: FormFailure) => form(ctx, record, valuesOf(record), { failure }, 422)

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
  return respond.view('maintenance::work-orders/delete', {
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
    const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteWorkOrder, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetWorkOrder, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
