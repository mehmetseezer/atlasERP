/** Proje · Zaman kayıtları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTimesheet,
  DeleteTimesheet,
  GetTimesheet,
  UpdateTimesheet,
  SubmitTimesheet,
  ApproveTimesheet,
  RejectTimesheet,
  WithdrawTimesheet,
  TimesheetMachine,
  ListProjects,
  ListTasks,
  ListTimesheetLinkChoices,
  GetTimesheetCustomFields,
  PageTimesheets,
  type TimesheetDto,
  type TimesheetInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { afterSave, fromProject, placeOf, tabUrl } from '../place.ts'

const PREFIX = 'timesheets'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.timesheet.create'), ctx.can('project.timesheet.update'), ctx.can('project.timesheet.delete')])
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

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const projectOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListProjects, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
/** Proje belliyse yalnızca onun görevleri */
const taskOptions = (ctx: HttpRequestContext, projectId?: string): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTasks, {})).filter((d) => !projectId || d.projectId === projectId).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTimesheetLinkChoices, { source: 'baseUser' }))
const titleOf = (d: TimesheetDto) => `${dmy(d.workDate)} · ${__('{hours} saat', { hours: num(d.hours) })}`
const statusLabel = (id: string) => TimesheetMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'submit': SubmitTimesheet,
  'approve': ApproveTimesheet,
  'withdraw': WithdrawTimesheet,
} as const
type TransitionId = keyof typeof TRANSITIONS | 'reject'

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: TimesheetDto) {
  const allowed = await Promise.all(TimesheetMachine.transitions.map((t) => ctx.can(`project.timesheet.${t.id}`)))
  return {
    steps: processSteps(TimesheetMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(TimesheetMachine, record.status) },
    // Faturalama tek kayıtta değil, Faturalanacak zamanlar ekranında yapılır.
    actions: TimesheetMachine.transitions
      .filter((t, i) => t.id !== 'invoice' && allowed[i])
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
  const [canReport, canExport] = await Promise.all([ctx.can('project.timesheet.report'), ctx.can('project.timesheet.export')])
  return [
    ...(canReport ? [{ text: __('Zaman raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-time`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function timesheetViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
  ]
  return [
    { text: __('Haftalık çizelge'), icon: 'ti ti-calendar-time', href: ctx.url(`${PREFIX}.week`) },
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    ...(current === 'index' ? [] : [{ text: mine ? __('Tümünü göster') : __('Yalnızca benimkiler'), icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }]),
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const timesheetMine = <T extends { readonly userId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.userId === ctx.userId) : rows

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetTimesheetCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetTimesheetCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, projectChoices, taskChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    projectOptions(ctx),
    taskOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'projectId', label: __('Proje'), options: projectChoices },
    { value: 'taskId', label: __('Görev'), options: taskChoices },
    { value: 'userId', label: __('Kişi'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTimesheets, { grid })
  return respond.view('project::timesheets/index', {
    canCreate,
    views: timesheetViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(projectChoices, d.projectId), optionLabel(taskChoices, d.taskId), optionLabel(baseUserChoices, d.userId), dmy(d.workDate), num(d.hours), d.billable ? __('Evet') : __('Hayır'), statusLabel(d.status)],
      tone: stateTone(TimesheetMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  projectId: string
  taskId: string
  userId: string
  workDate: string
  hours: string
  billable: string
  description: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: TimesheetDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [projectChoices, taskChoices, baseUserChoices] = await Promise.all([projectOptions(ctx), taskOptions(ctx, values.projectId), baseUserOptions(ctx)])
  const open = !record || record.status === TimesheetMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'project::timesheets/form',
    {
      record: record ?? null,
      title: record ? titleOf(record) : __('Yeni zaman kaydı'),
      number: record ? optionLabel(projectChoices, record.projectId).split(' · ')[0] : '',
      system: record ? { billRate: num(record.billRate), rejectReason: record.rejectReason, fromHelpdesk: record.source === 'helpdesk' } : null,
      canReject: flow.actions.some((a) => a.id === 'reject' && !a.disabled),
      values,
      options: {
        projectId: withCurrent(projectChoices, values.projectId),
        taskId: withCurrent(taskChoices, values.taskId),
        userId: withCurrent(withMe(ctx, baseUserChoices), values.userId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      ...flow,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      place: await placeOf(ctx, values.projectId, 'time', { route: `${PREFIX}.index`, label: __('Zaman kayıtları') }),
      returns: str(ctx.body.back) || (str(ctx.query.taskId) ? 'task' : fromProject(ctx) ? 'project' : ''),
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        invoice: record?.invoiceId ? `/finance/invoices/${record.invoiceId}` : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: TimesheetDto): Values => ({
  projectId: d.projectId ?? '',
  taskId: d.taskId ?? '',
  userId: d.userId ?? '',
  workDate: d.workDate ?? '',
  hours: d.hours ?? '',
  billable: d.billable ? 'true' : '',
  description: d.description,
})

const read = (ctx: HttpRequestContext): Values => ({
  projectId: str(ctx.body.projectId),
  taskId: str(ctx.body.taskId),
  userId: str(ctx.body.userId),
  workDate: str(ctx.body.workDate),
  hours: str(ctx.body.hours),
  billable: flag(ctx.body.billable) ? 'true' : '',
  description: str(ctx.body.description),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.projectId ? { projectId: v.projectId } : {}),
    ...(v.taskId ? { taskId: v.taskId } : {}),
    ...(v.userId ? { userId: v.userId } : {}),
    ...(v.workDate ? { workDate: v.workDate } : {}),
    ...(v.hours ? { hours: v.hours } : {}),
    billable: v.billable === 'true',
    description: v.description,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as TimesheetInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  projectId: str(ctx.query.projectId),
  taskId: str(ctx.query.taskId),
  userId: ctx.userId ?? '',
  workDate: localDate(new Date()),
  billable: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateTimesheet, inputOf(v))
    if (str(ctx.body.back) === 'task' && record.taskId) return respond.redirect(`${ctx.url('tasks.show', { id: record.taskId })}?saved=1`)
    return respond.redirect(afterSave(ctx, record.projectId, 'time', ctx.url(`${PREFIX}.show`, { id: record.id })))
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateTimesheet, {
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
  const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
  return respond.view('project::timesheets/delete', {
    record,
    title: titleOf(record),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
    try {
      const key = { id: record.id, version: Number(ctx.body.version) || record.version }
      if (transition === 'reject') await ctx.commands.dispatch(RejectTimesheet, { ...key, rejectReason: str(ctx.body.rejectReason) })
      else await ctx.commands.dispatch(TRANSITIONS[transition], key)
      return respond.redirect(afterSave(ctx, record.projectId, 'time', ctx.url(`${PREFIX}.show`, { id: record.id })))
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(DeleteTimesheet, { id: ctx.params.id! })
    return respond.redirect(tabUrl(ctx, record.projectId, 'time'))
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
