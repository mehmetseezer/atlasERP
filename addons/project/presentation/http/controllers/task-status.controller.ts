/** Proje · Görev durumları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTaskStatus,
  DeleteTaskStatus,
  GetTaskStatus,
  ListTaskStatuses,
  UpdateTaskStatus,
  DefaultTaskStatuses,
  LoadDefaultTaskStatuses,
  ListProjects,
  type TaskStatusDto,
  type TaskStatusInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'task-statuses'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.task-status.create'), ctx.can('project.task-status.update'), ctx.can('project.task-status.delete')])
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

const projectOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListProjects, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], projectChoices] = await Promise.all([
    ctx.queries.ask(ListTaskStatuses, {}),
    can(ctx),
    projectOptions(ctx),
  ])
  return respond.view('project::task-statuses/index', {
    canCreate,
    // Kodu listede olmayan hazır kayıt varsa düğme görünür.
    loadable: canCreate && DefaultTaskStatuses.some((s) => !rows.some((d) => d.code === s.code)),
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, d.sequence === null ? '' : String(d.sequence), d.isDone ? __('Evet') : __('Hayır'), optionLabel(projectChoices, d.projectId)],
      })),
      [
        { value: 'code', label: __('Kod'), text: (r) => r.cells[0]! },
        { value: 'name', label: __('Ad'), text: (r) => r.cells[1]! },
        { value: 'projectId', label: __('Yalnızca bu projede'), text: (r) => r.cells[4]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), defaults: ctx.url(`${PREFIX}.defaults`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  sequence: string
  isDone: string
  projectId: string
}

async function form(
  ctx: HttpRequestContext,
  record: TaskStatusDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [projectChoices] = await Promise.all([projectOptions(ctx)])
  return respond.view(
    'project::task-statuses/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni görev durumu'),
      number: record ? record.code : '',
      values,
      options: {
        projectId: withCurrent(projectChoices, values.projectId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: TaskStatusDto): Values => ({
  code: d.code,
  name: d.name,
  sequence: d.sequence === null ? '' : String(d.sequence),
  isDone: d.isDone ? 'true' : '',
  projectId: d.projectId ?? '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  sequence: str(ctx.body.sequence),
  isDone: flag(ctx.body.isDone) ? 'true' : '',
  projectId: str(ctx.body.projectId),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    ...(v.sequence ? { sequence: Number(v.sequence) } : {}),
    isDone: v.isDone === 'true',
    ...(v.projectId ? { projectId: v.projectId } : {}),
  }) as TaskStatusInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(LoadDefaultTaskStatuses, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateTaskStatus, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTaskStatus, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTaskStatus, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateTaskStatus, {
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
  const record = await ctx.queries.ask(GetTaskStatus, { id: ctx.params.id! })
  return respond.view('project::task-statuses/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteTaskStatus, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTaskStatus, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
