/** Proje · Görevler: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
import { AuthorizationError, ValidationError, __, dateText } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListTasks,
  ListTaskStatuses,
  ListProjects,
  ListTaskLinkChoices,
  MoveTask,
  type TaskDto,
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { taskMine, taskViews } from './task.controller.ts'

const PREFIX = 'tasks'
interface Option {
  readonly value: string
  readonly label: string
}
/** Bağlı kaydı görme izni olmayan kullanıcıda etiket boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
const labelOf = (options: readonly Option[], value: string | null) => options.find((o) => o.value === value)?.label ?? ''
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toLocaleUpperCase('tr-TR')).join('')

/** Panonun sütunları; projenin sayfasında yalnızca o projenin görevleri */
export async function taskColumns(ctx: HttpRequestContext, projectId: string) {
  const [all, columns, canMove, project, baseUser] = await Promise.all([
    ctx.queries.ask(ListTasks, {}),
    ctx.queries.ask(ListTaskStatuses, {}),
    ctx.can('project.task.update'),
    readable(async () => (await ctx.queries.ask(ListProjects, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))),
    readable(() => ctx.queries.ask(ListTaskLinkChoices, { source: 'baseUser' })),
  ])
  const rows = taskMine(ctx, all).filter((d) => !projectId || d.projectId === projectId)
  // Projenin kendi durumları varsa yalnızca onlar; proje seçilmediyse ortak durumlar ve ekrandaki görevlerin durumları.
  const own = columns.filter((s) => projectId && s.projectId === projectId)
  const used = new Set(rows.map((d) => d.statusId))
  const shown = own.length ? own : columns.filter((s) => !s.projectId || (!projectId && used.has(s.id)))
  const today = localDate(new Date())
  const done = new Set(columns.filter((s) => s.isDone).map((s) => s.id))
  const card = (d: TaskDto) => ({
    id: d.id,
    code: d.number || ' ',
    title: d.name,
    href: ctx.url(`${PREFIX}.show`, { id: d.id }),
    subtitle: projectId ? '' : labelOf(project, d.projectId),
    ownerName: labelOf(baseUser, d.assigneeId),
    initials: initials(labelOf(baseUser, d.assigneeId)),
    dateLabel: dmy(d.plannedEnd),
    isOverdue: !!d.plannedEnd && d.plannedEnd < today && !done.has(d.statusId ?? ''),
  })
  const column = (id: string, title: string, list: readonly TaskDto[]) => ({
    id,
    title,
    items: list.map(card),
  })
  const known = new Set(shown.map((s) => s.id))
  const rest = rows.filter((d) => !d.statusId || !known.has(d.statusId))
  return {
    columns: [
      ...(rest.length ? [column('', __('Diğer durumlar'), rest)] : []),
      ...[...shown].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)).map((s) => column(s.id, s.projectId && !projectId ? `${s.name} (${labelOf(project, s.projectId).split(' · ')[0]})` : s.name, rows.filter((d) => d.statusId === s.id))),
    ],
    count: rows.length,
    projects: project,
    move: canMove ? ctx.url(`${PREFIX}.board`).replace(/board$/, ':id/move') : '',
  }
}

export async function board(ctx: HttpRequestContext): Promise<HttpResponse> {
  const projectId = typeof ctx.query.projectId === 'string' ? ctx.query.projectId : ''
  const [{ move, ...shown }, canCreate] = await Promise.all([taskColumns(ctx, projectId), ctx.can('project.task.create')])
  return respond.view('project::tasks/board', {
    ...shown,
    canCreate,
    projectId,
    mine: ctx.query.mine === '1',
    views: taskViews(ctx, 'board'),
    links: { board: ctx.url(`${PREFIX}.board`), create: ctx.url(`${PREFIX}.new`) + (projectId ? `?projectId=${projectId}` : ''), move },
  })
}

const refused = (f: FormFailure): HttpResponse =>
  respond.json({ error: { message: f.message, fields: f.fields } }, 422)

/** Sürüklenen kart: reddedilirse kart eski sütununa döner ve neden gösterilir. */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(MoveTask, { id: ctx.params.id!, statusId: String(ctx.body.statusId ?? '') })
    return respond.json({ ok: true })
  } catch (error) {
    // Genel form iletisi yerine hangi alanların eksik olduğu söylenir.
    if (error instanceof ValidationError && error.message !== 'Geçersiz girdi') return refused({ ...formFailure(error), message: error.message })
    return refused(formFailure(error))
  }
}
