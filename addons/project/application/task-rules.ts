/** Görev kuralları: projeye uygun durum, aynı projede üst görev, ekipten sorumlu. */
import { ValidationError } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import type { TaskInput } from '../contracts/index.ts'
import { isDate } from '../domain/time.ts'
import { visibleProject, worksOn } from './access.ts'
import type { ProjectAppTables, TaskRow, TaskStatusRow } from './rows.ts'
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
  if (!first) throw new ValidationError('Geçersiz girdi', [{ path: 'statusId', message: 'önce Görev durumları ekranından durum ekleyin' }])
  return { ...input, statusId: first.id }
}

export async function assertRules(t: ProjectAppTables, ctx: HandlerContext, input: TaskInput, before?: TaskRow): Promise<void> {
  const project = await t.projects.findOne({ id: input.projectId })
  if (!project || !(await visibleProject(ctx, t))(project)) throw new ValidationError('Geçersiz girdi', [{ path: 'projectId', message: 'kayıt bulunamadı' }])
  const issues: Array<{ path: string; message: string }> = []
  if (isClosed(project)) issues.push({ path: 'projectId', message: 'proje kapalı; görev eklenemez ve değiştirilemez' })
  const moved = !!before && before.project_id !== input.projectId
  if (moved && ((await t.timesheets.findOne({ task_id: before.id })) || (await t.tasks.findOne({ parent_id: before.id }))))
    issues.push({ path: 'projectId', message: 'zaman kaydı ya da alt görevi olan görev başka projeye taşınamaz' })
  if (input.statusId && (moved || input.statusId !== before?.status_id) && !(await statusesOf(t, project.id)).some((s) => s.id === input.statusId))
    issues.push({ path: 'statusId', message: 'bu projede kullanılmıyor' })
  if (input.assigneeId && (moved || input.assigneeId !== before?.assignee_id) && !(await worksOn(t, project, input.assigneeId)))
    issues.push({ path: 'assigneeId', message: 'kişi bu projenin ekibinde değil' })
  for (const path of ['plannedStart', 'plannedEnd'] as const) if (input[path] && !isDate(input[path])) issues.push({ path, message: 'geçerli bir tarih değil' })
  if (input.plannedStart && input.plannedEnd && input.plannedEnd < input.plannedStart) issues.push({ path: 'plannedEnd', message: 'başlangıçtan önce olamaz' })
  if (input.estimateHours?.startsWith('-')) issues.push({ path: 'estimateHours', message: 'eksi olamaz' })
  // Üst görev zinciri kendisine dönmez.
  const seen = new Set<string>()
  for (let id = input.parentId; id && !seen.has(id); ) {
    seen.add(id)
    const parent = await t.tasks.findOne({ id })
    if (parent && parent.project_id !== project.id) issues.push({ path: 'parentId', message: 'üst görev aynı projede olmalı' })
    if (id === before?.id) issues.push({ path: 'parentId', message: 'görev kendi alt görevine bağlanamaz' })
    id = parent?.parent_id ?? undefined
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}
