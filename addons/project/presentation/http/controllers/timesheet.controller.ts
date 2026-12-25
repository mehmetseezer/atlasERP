/** Proje · Zaman kayıtları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { gridPage, localDate, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTimesheet,
  DeleteTimesheet,
  GetTimesheet,
  ListTimesheets,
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
  GetTimesheetTimeline,
  type TimesheetDto,
  type TimesheetInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'timesheets'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.timesheet.create'), ctx.can('project.timesheet.update'), ctx.can('project.timesheet.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 4 }))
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
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: 'Listede olmayan kayıt' }]

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: 'Ben' }, ...options]

const projectOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListProjects, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const taskOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTasks, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTimesheetLinkChoices, { source: 'baseUser' }))
const titleOf = (d: TimesheetDto) => `${dmy(d.workDate)} · ${num(d.hours)} saat`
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
          title: ready ? t.label : `Bu durumda yapılamaz (şu an: ${statusLabel(record.status)})`,
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('project.timesheet.report'), ctx.can('project.timesheet.export')])
  return [
    ...(canReport ? [{ text: 'Zaman raporu', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-time`) }] : []),
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function timesheetViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: 'Liste', icon: 'ti ti-list' },
  ]
  return [
    { text: 'Haftalık çizelge', icon: 'ti ti-calendar-time', href: ctx.url(`${PREFIX}.week`) },
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    { text: mine ? 'Tümünü göster' : 'Yalnızca benimkiler', icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) },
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

/** Kaydın geçmişi, ekrandaki biçimiyle */
const timelineOf = async (ctx: HttpRequestContext, id: string) =>
  (await ctx.queries.ask(GetTimesheetTimeline, { id })).map((e) => ({
    icon: e.icon,
    title: e.title,
    text: [e.by ?? 'Sistem', e.text].filter(Boolean).join(' · '),
    time: new Date(e.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }),
  }))


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, [canCreate], reports, projectChoices, taskChoices, baseUserChoices] = await Promise.all([
    ctx.queries.ask(ListTimesheets, {}),
    can(ctx),
    outputs(ctx),
    projectOptions(ctx),
    taskOptions(ctx),
    baseUserOptions(ctx),
  ])
  const rows = timesheetMine(ctx, all)
  return respond.view('project::timesheets/index', {
    canCreate,
    views: timesheetViews(ctx, 'index'),
    reports,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [optionLabel(projectChoices, d.projectId), optionLabel(taskChoices, d.taskId), optionLabel(baseUserChoices, d.userId), dmy(d.workDate), num(d.hours), d.billable ? 'Evet' : 'Hayır', statusLabel(d.status)],
        tone: stateTone(TimesheetMachine, d.status),
      })),
      [
        { value: 'projectId', label: 'Proje', text: (r) => r.cells[0]! },
        { value: 'taskId', label: 'Görev', text: (r) => r.cells[1]! },
        { value: 'userId', label: 'Kişi', text: (r) => r.cells[2]! },
      ]
    ),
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
  const [projectChoices, taskChoices, baseUserChoices] = await Promise.all([projectOptions(ctx), taskOptions(ctx), baseUserOptions(ctx)])
  const open = !record || record.status === TimesheetMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'project::timesheets/form',
    {
      record: record ?? null,
      title: record ? titleOf(record) : 'Yeni zaman kaydı',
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
      timeline: record ? await timelineOf(ctx, record.id) : [],
      ...extra,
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
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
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
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteTimesheet, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
