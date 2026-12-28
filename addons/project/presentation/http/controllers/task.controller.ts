/** Proje · Görevler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, NotFoundError, ValidationError, __, dateText, numberLocale } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTask,
  DeleteTask,
  GetTask,
  ListTasks,
  GetTaskTime,
  UpdateTask,
  TaskPriorityOptions,
  ListProjects,
  ListTaskStatuses,
  ListMembers,
  GetProject,
  MoveTask,
  ListTaskLinkChoices,
  GetTaskCustomFields,
  TaskPanel,
  PageTasks,
  type TaskDto,
  type TaskStatusDto,
  type TaskInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { afterSave, fromProject, placeOf, tabUrl } from '../place.ts'

const PREFIX = 'tasks'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.task.create'), ctx.can('project.task.update'), ctx.can('project.task.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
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
const taskStatusOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTaskStatuses, {})).map((d) => ({ value: d.id, label: d.name }))
  )
/** Projenin kendi durumları, yoksa ortak durumlar; proje belli değilse hepsi. */
export async function statusesFor(ctx: HttpRequestContext, projectId: string | undefined): Promise<TaskStatusDto[]> {
  const all = await ctx.queries.ask(ListTaskStatuses, {})
  if (!projectId) return all
  const own = all.filter((s) => s.projectId === projectId)
  return (own.length ? own : all.filter((s) => !s.projectId)).sort((a, b) => a.sequence - b.sequence)
}
/** Göreve yalnızca ekipten kişi atanır; projeyi bütün şirket görüyorsa herkes. */
export async function assigneeOptions(ctx: HttpRequestContext, projectId: string | undefined): Promise<Option[]> {
  const people = withMe(ctx, await baseUserOptions(ctx))
  if (!projectId) return people
  try {
    const [project, members] = await Promise.all([ctx.queries.ask(GetProject, { id: projectId }), ctx.queries.ask(ListMembers, {})])
    if (project.privacy === 'company') return people
    const team = new Set([project.managerUserId, ...members.filter((m) => m.projectId === projectId).map((m) => m.userId)])
    return people.filter((o) => team.has(o.value))
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError) return people
    throw error
  }
}
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTaskLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('project.task.report'), ctx.can('project.task.export')])
  return [
    ...(canReport ? [{ text: __('Görev raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function taskViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'board', text: __('Görev panosu'), icon: 'ti ti-layout-kanban' },
    { name: 'calendar', text: __('Görev takvimi'), icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    ...(current === 'index' ? [] : [{ text: mine ? __('Tümünü göster') : __('Yalnızca benimkiler'), icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }]),
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const taskMine = <T extends { readonly assigneeId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.assigneeId === ctx.userId) : rows

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetTaskCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetTaskCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, projectChoices, taskStatusChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    projectOptions(ctx),
    taskStatusOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Görev no') },
    { value: 'name', label: __('Görev') },
    { value: 'projectId', label: __('Proje'), options: projectChoices },
    { value: 'statusId', label: __('Durum'), options: taskStatusChoices },
    { value: 'assigneeId', label: __('Atanan'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTasks, { grid })
  return respond.view('project::tasks/index', {
    canCreate,
    views: taskViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, d.name, optionLabel(projectChoices, d.projectId), optionLabel(taskStatusChoices, d.statusId), optionLabel(baseUserChoices, d.assigneeId), optionLabel(TaskPriorityOptions, d.priority), dmy(d.plannedEnd)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  projectId: string
  parentId: string
  statusId: string
  assigneeId: string
  priority: string
  plannedStart: string
  plannedEnd: string
  estimateHours: string
  billable: string
  description: string
  custom?: Record<string, unknown> | undefined
}

/** Göreve yazılan süre, tahminle birlikte */
async function figures(ctx: HttpRequestContext, record: TaskDto) {
  const spent = Number((await ctx.queries.ask(GetTaskTime, { taskId: record.id })).hours)
  const estimate = Number(record.estimateHours ?? 0)
  const text = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 2 })
  const percent = estimate ? Math.floor((spent * 100) / estimate) : 0
  return [
    { label: __('Yazılan süre'), value: `${text(spent)} saat`, ...(estimate ? { sub: __('Tahmin {estimate} saat · %{percent}', { estimate: text(estimate), percent }), meter: { value: percent, variant: percent > 100 ? 'danger' : 'primary' } } : {}) },
  ]
}

async function form(
  ctx: HttpRequestContext,
  record: TaskDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [projectChoices, taskChoices, taskStatusChoices, baseUserChoices] = await Promise.all([projectOptions(ctx), taskOptions(ctx, values.projectId), readable(async () => (await statusesFor(ctx, values.projectId)).map((d) => ({ value: d.id, label: d.name }))), assigneeOptions(ctx, values.projectId)])
  const children = record && (await ctx.can('project.task.read')) ? (await ctx.queries.ask(ListTasks, {})).filter((x) => x.parentId === record.id).reverse() : []
  const panels = record ? await ctx.panels(TaskPanel, { taskId: record.id }) : []
  return respond.view(
    'project::tasks/form',
    {
      record: record ?? null,
      figs: record ? await figures(ctx, record) : [],
      title: record ? record.name : __('Yeni görev'),
      number: record ? record.number : '',
      values,
      options: {
        projectId: withCurrent(projectChoices, values.projectId),
        parentId: withCurrent(taskChoices, values.parentId),
        statusId: withCurrent(taskStatusChoices, values.statusId),
        assigneeId: withCurrent(baseUserChoices, values.assigneeId),
        priority: TaskPriorityOptions,
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      meta: record ? [{ icon: 'ti ti-circle-dot', text: optionLabel(taskStatusChoices, record.statusId) }].filter((m) => m.text) : [],
      moves: record && canUpdate ? taskStatusChoices.filter((o) => o.value !== record.statusId) : [],
      children: children.map((x) => ({ href: ctx.url(`${PREFIX}.show`, { id: x.id }), name: `${x.number} ${x.name}`, status: optionLabel(taskStatusChoices, x.statusId), person: optionLabel(baseUserChoices, x.assigneeId), due: dmy(x.plannedEnd) })),
      panels,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      place: await placeOf(ctx, values.projectId, 'tasks', { route: `${PREFIX}.index`, label: __('Görevler') }),
      returns: fromProject(ctx) ? 'project' : '',
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        status: record ? ctx.url(`${PREFIX}.set-status`, { id: record.id }) : '',
        child: record && canCreate ? `${ctx.url(`${PREFIX}.new`)}?projectId=${record.projectId}&parentId=${record.id}` : '',
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        time: record && (await ctx.can('project.timesheet.create')) ? `${ctx.url('timesheets.new')}?projectId=${record.projectId}&taskId=${record.id}` : '',
      },
    },
    status
  )
}

const valuesOf = (d: TaskDto): Values => ({
  name: d.name,
  projectId: d.projectId ?? '',
  parentId: d.parentId ?? '',
  statusId: d.statusId ?? '',
  assigneeId: d.assigneeId ?? '',
  priority: d.priority ?? '',
  plannedStart: d.plannedStart ?? '',
  plannedEnd: d.plannedEnd ?? '',
  estimateHours: d.estimateHours ?? '',
  billable: d.billable ? 'true' : '',
  description: d.description,
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  projectId: str(ctx.body.projectId),
  parentId: str(ctx.body.parentId),
  statusId: str(ctx.body.statusId),
  assigneeId: str(ctx.body.assigneeId),
  priority: str(ctx.body.priority),
  plannedStart: str(ctx.body.plannedStart),
  plannedEnd: str(ctx.body.plannedEnd),
  estimateHours: str(ctx.body.estimateHours),
  billable: flag(ctx.body.billable) ? 'true' : '',
  description: str(ctx.body.description),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    ...(v.projectId ? { projectId: v.projectId } : {}),
    ...(v.parentId ? { parentId: v.parentId } : {}),
    ...(v.statusId ? { statusId: v.statusId } : {}),
    ...(v.assigneeId ? { assigneeId: v.assigneeId } : {}),
    ...(v.priority ? { priority: v.priority } : {}),
    ...(v.plannedStart ? { plannedStart: v.plannedStart } : {}),
    ...(v.plannedEnd ? { plannedEnd: v.plannedEnd } : {}),
    ...(v.estimateHours ? { estimateHours: v.estimateHours } : {}),
    billable: v.billable === 'true',
    description: v.description,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as TaskInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  projectId: str(ctx.query.projectId),
  parentId: str(ctx.query.parentId),
  assigneeId: ctx.userId ?? '',
  priority: 'normal',
  billable: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateTask, inputOf(v))
    return respond.redirect(afterSave(ctx, record.projectId, 'tasks', ctx.url(`${PREFIX}.show`, { id: record.id })))
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTask, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTask, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateTask, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

/** Görevin durumunu düğmeyle değiştirir; panoda sürüklemeyle aynı komuttur. */
export async function setStatus(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTask, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(MoveTask, { id: record.id, statusId: str(ctx.body.statusId) })
    const own = ctx.url(`${PREFIX}.show`, { id: record.id })
    return respond.redirect(str(ctx.body.back) === 'workspace' ? ctx.url('workspace.index') : afterSave(ctx, record.projectId, 'tasks', own))
  } catch (error) {
    const failure = formFailure(error)
    return form(ctx, record, valuesOf(record), { failure: error instanceof ValidationError ? { ...failure, message: error.message } : failure }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTask, { id: ctx.params.id! })
  return respond.view('project::tasks/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTask, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(DeleteTask, { id: ctx.params.id! })
    return respond.redirect(tabUrl(ctx, record.projectId, 'tasks'))
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
