/** Görev kuralları: projeye uygun durum, aynı projede üst görev, ekipten sorumlu. */
import { ValidationError, __, sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import type { TaskInput } from '../contracts/index.ts'
import { isDate } from '../domain/time.ts'
import { visibleProject, worksOn } from './access.ts'
import type { ProjectAppTables, TaskRow, TaskStatusRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { isClosed } from './time.ts'

/** Projenin kendi durumları; tanımlı değilse bütün projelerin ortak durumları. */
export async function statusesOf(t: Pick<ProjectAppTables, 'taskStatuses'>, projectId: string): Promise<TaskStatusRow[]> {
  const all = await t.taskStatuses.find({}, { orderBy: [['sequence', 'asc']] })
  const own = all.filter((s) => s.project_id === projectId)
  return own.length ? own : all.filter((s) => !s.project_id)
}

/** Durum seçilmediyse projenin ilk durumu. */
export async function withStatus<T extends TaskInput>(t: Pick<ProjectAppTables, 'taskStatuses'>, input: T): Promise<T> {
  if (input.statusId) return input
  const [first] = await statusesOf(t, input.projectId)
  if (!first) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'statusId', message: __('önce Görev durumları ekranından durum ekleyin') }])
  return { ...input, statusId: first.id }
}

/**
 * Öncül bitmeden ardıl başlamaz (Modül Kitapçığı project, bağımlılık kuralı). Ardıl ilk durumundan ayrılırken bakılır;
 * ayar "uyar" ise iş yürür, işlemi yapan ve görevin sorumlusu bildirim alır.
 */
export async function checkPredecessors(t: ProjectAppTables, ctx: HandlerContext, task: TaskRow, statusId: string | null): Promise<void> {
  if (!statusId || statusId === task.status_id) return
  const [first] = await statusesOf(t, task.project_id)
  if (statusId === first?.id) return
  const done = new Set((await t.taskStatuses.find({ is_done: 1 })).map((s) => s.id))
  const open: string[] = []
  for (const link of await t.taskLinks.find({ to_task_id: task.id })) {
    const before = await t.tasks.findOne({ id: link.from_task_id })
    if (before && !done.has(before.status_id ?? '')) open.push(`${before.number} ${before.name}`)
  }
  if (!open.length) return
  const message = __('öncül görev bitmedi: {open}', { open: open.join(', ') })
  if ((await loadSettings(t.settings)).linkRule === 'block') throw new ValidationError(__('Görev başlatılamaz, {message}.', { message }), [{ path: 'statusId', message }])
  await ctx.notifications.notify([...new Set([ctx.principal?.userId, task.assignee_id].filter((id) => !!id))] as string[], {
    kind: 'project.task-predecessor-open',
    title: sourceText('Öncülü bitmeden başlatılan görev'),
    body: `${task.number} ${task.name} · ${message}`,
    link: `/project/tasks/${task.id}`,
    resource: { type: 'project.task', id: task.id },
    includeActor: true,
  })
}

export async function assertRules(t: ProjectAppTables, ctx: HandlerContext, input: TaskInput, before?: TaskRow): Promise<void> {
  const project = await t.projects.findOne({ id: input.projectId })
  if (!project || !(await visibleProject(ctx, t))(project)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'projectId', message: __('kayıt bulunamadı') }])
  const issues: Array<{ path: string; message: string }> = []
  if (isClosed(project)) issues.push({ path: 'projectId', message: __('proje kapalı; görev eklenemez ve değiştirilemez') })
  const moved = !!before && before.project_id !== input.projectId
  if (moved && ((await t.timesheets.findOne({ task_id: before.id })) || (await t.tasks.findOne({ parent_id: before.id })) || (await t.milestones.findOne({ task_id: before.id })) || (await t.taskLinks.findOne({ from_task_id: before.id })) || (await t.taskLinks.findOne({ to_task_id: before.id }))))
    issues.push({ path: 'projectId', message: __('zaman kaydı, alt görevi, bağımlılığı ya da kilometre taşı olan görev başka projeye taşınamaz') })
  if (input.statusId && (moved || input.statusId !== before?.status_id) && !(await statusesOf(t, project.id)).some((s) => s.id === input.statusId))
    issues.push({ path: 'statusId', message: __('bu projede kullanılmıyor') })
  if (input.assigneeId && (moved || input.assigneeId !== before?.assignee_id) && !(await worksOn(t, project, input.assigneeId)))
    issues.push({ path: 'assigneeId', message: __('kişi bu projenin ekibinde değil') })
  for (const path of ['plannedStart', 'plannedEnd'] as const) if (input[path] && !isDate(input[path])) issues.push({ path, message: __('geçerli bir tarih değil') })
  if (input.plannedStart && input.plannedEnd && input.plannedEnd < input.plannedStart) issues.push({ path: 'plannedEnd', message: __('başlangıçtan önce olamaz') })
  if (input.estimateHours?.startsWith('-')) issues.push({ path: 'estimateHours', message: __('eksi olamaz') })
  // Üst görev zinciri kendisine dönmez.
  const seen = new Set<string>()
  for (let id = input.parentId; id && !seen.has(id); ) {
    seen.add(id)
    const parent = await t.tasks.findOne({ id })
    if (parent && parent.project_id !== project.id) issues.push({ path: 'parentId', message: __('üst görev aynı projede olmalı') })
    if (id === before?.id) issues.push({ path: 'parentId', message: __('görev kendi alt görevine bağlanamaz') })
    id = parent?.parent_id ?? undefined
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}
