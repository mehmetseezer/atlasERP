/** Proje · Görev bağımlılıkları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTaskLink,
  DeleteTaskLink,
  GetTaskLink,
  PageTaskLinks,
  UpdateTaskLink,
  ListTasks,
  ListProjects,
  type TaskLinkDto,
  type TaskLinkInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { afterSave, fromProject, placeOf, tabUrl } from '../place.ts'

const PREFIX = 'task-links'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.task-link.create'), ctx.can('project.task-link.update'), ctx.can('project.task-link.delete')])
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

const taskOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTasks, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const projectOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListProjects, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], taskChoices, projectChoices] = await Promise.all([
    can(ctx),
    taskOptions(ctx),
    projectOptions(ctx),
  ])
  const fields = [
    { value: 'fromTaskId', label: __('Öncül görev'), options: taskChoices },
    { value: 'toTaskId', label: __('Ardıl görev'), options: taskChoices },
    { value: 'projectId', label: __('Proje'), options: projectChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTaskLinks, { grid })
  return respond.view('project::task-links/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(taskChoices, d.fromTaskId), optionLabel(taskChoices, d.toTaskId), d.lagDays === null ? '' : String(d.lagDays), optionLabel(projectChoices, d.projectId)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  fromTaskId: string
  toTaskId: string
  lagDays: string
}

async function form(
  ctx: HttpRequestContext,
  record: TaskLinkDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [taskChoices, projectChoices] = await Promise.all([taskOptions(ctx), projectOptions(ctx)])
  return respond.view(
    'project::task-links/form',
    {
      record: record ?? null,
      title: record ? __('Görev bağımlılığı') : __('Yeni görev bağımlılığı'),
      number: record ? '' : '',
      values,
      options: {
        fromTaskId: withCurrent(taskChoices, values.fromTaskId),
        toTaskId: withCurrent(taskChoices, values.toTaskId),
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { projectId: optionLabel(projectChoices, record.projectId) } : {},
      deletable: !!record && canDelete,
      ...extra,
      place: await placeOf(ctx, record?.projectId || str(ctx.query.projectId) || str(ctx.body.projectId), 'plan', { route: `${PREFIX}.index`, label: __('Görev bağımlılıkları') }),
      returns: fromProject(ctx) ? 'project' : '',
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: TaskLinkDto): Values => ({
  fromTaskId: d.fromTaskId ?? '',
  toTaskId: d.toTaskId ?? '',
  lagDays: d.lagDays === null ? '' : String(d.lagDays),
})

const read = (ctx: HttpRequestContext): Values => ({
  fromTaskId: str(ctx.body.fromTaskId),
  toTaskId: str(ctx.body.toTaskId),
  lagDays: str(ctx.body.lagDays),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.fromTaskId ? { fromTaskId: v.fromTaskId } : {}),
    ...(v.toTaskId ? { toTaskId: v.toTaskId } : {}),
    ...(v.lagDays ? { lagDays: Number(v.lagDays) } : {}),
  }) as TaskLinkInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  lagDays: '0',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateTaskLink, inputOf(v))
    return respond.redirect(afterSave(ctx, record.projectId, 'plan', ctx.url(`${PREFIX}.show`, { id: record.id })))
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTaskLink, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTaskLink, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateTaskLink, {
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
  const record = await ctx.queries.ask(GetTaskLink, { id: ctx.params.id! })
  return respond.view('project::task-links/delete', {
    record,
    title: __('Görev bağımlılığı'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTaskLink, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(DeleteTaskLink, { id: ctx.params.id! })
    return respond.redirect(record.projectId ? tabUrl(ctx, record.projectId, 'plan') : ctx.url(`${PREFIX}.index`))
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
