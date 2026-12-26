/**
 * Görünürlük (Modül Kitapçığı project, kural 9 ve kabul 5). Ekip gizlilikli projeyi yöneticisi, ekip üyeleri ve
 * `project.project.read-all` izni olanlar görür; başkasına kayıt yokmuş gibi davranılır (404).
 */
import { matchesAny, type HandlerContext, type TableFilter } from '@atlas/sdk'
import type { AccessTables, MemberRow, ProjectRow, TaskRow, TimesheetRow } from './rows.ts'

export type Viewer = Pick<HandlerContext, 'principal' | 'can'>
type ProjectKey = Pick<ProjectRow, 'id' | 'manager_user_id' | 'privacy'>

const isSystem = (ctx: Viewer) => ctx.principal?.kind === 'system'
/** Hiçbir projeyle eşleşmeyen kimlik: oturumsuz çağrı hiçbir ekipte değildir. */
const meOf = (ctx: Viewer) => ctx.principal?.userId ?? ''

export async function projectScope(ctx: Viewer, t: AccessTables): Promise<Array<TableFilter<ProjectRow>>> {
  if (isSystem(ctx) || (await ctx.can('project.project.read-all'))) return [{}]
  const me = meOf(ctx)
  const teams = (await t.members.find({ user_id: me })).map((m) => m.project_id)
  return [{ privacy: 'company' }, { manager_user_id: me }, { id: { in: teams } }]
}
export async function visibleProject(ctx: Viewer, t: AccessTables): Promise<(row: ProjectKey) => boolean> {
  const scope = await projectScope(ctx, t)
  return (row) => matchesAny<ProjectRow>(scope, row)
}

async function visibleProjectIds(ctx: Viewer, t: AccessTables): Promise<Set<string>> {
  return new Set((await t.projects.select({ anyOf: [await projectScope(ctx, t)] })).map((p) => p.id))
}

export async function visibleMember(ctx: Viewer, t: AccessTables): Promise<(row: Pick<MemberRow, 'project_id'>) => boolean> {
  const ids = await visibleProjectIds(ctx, t)
  return (row) => ids.has(row.project_id)
}

/** Kilometre taşı, hakediş, masraf ve bağımlılık projesini görenlere açıktır. */
export async function projectItemScope<T extends { project_id: string } = { project_id: string }>(ctx: Viewer, t: AccessTables): Promise<Array<TableFilter<T>>> {
  if (isSystem(ctx) || (await ctx.can('project.project.read-all'))) return [{}]
  return [{ project_id: { in: [...(await visibleProjectIds(ctx, t))] } } as TableFilter<T>]
}
export async function visibleItem(ctx: Viewer, t: AccessTables): Promise<(row: { readonly project_id: string }) => boolean> {
  const scope = await projectItemScope(ctx, t)
  return (row) => matchesAny<{ project_id: string }>(scope, row)
}

/** Görev, projesini görenlere açıktır; `project.task.read-all` proje ayırt etmez. */
export async function taskScope(ctx: Viewer, t: AccessTables): Promise<Array<TableFilter<TaskRow>>> {
  if (isSystem(ctx) || (await ctx.can('project.task.read-all'))) return [{}]
  return [{ project_id: { in: [...(await visibleProjectIds(ctx, t))] } }]
}
export async function visibleTask(ctx: Viewer, t: AccessTables): Promise<(row: Pick<TaskRow, 'project_id'>) => boolean> {
  const scope = await taskScope(ctx, t)
  return (row) => matchesAny<TaskRow>(scope, row)
}

/** Kişi kendi zamanını, proje yöneticisi projesinin zamanını görür; hepsi için `project.timesheet.read-all` gerekir. */
export async function timesheetScope(ctx: Viewer, t: AccessTables): Promise<Array<TableFilter<TimesheetRow>>> {
  const me = meOf(ctx)
  return [...(await managedScope(ctx, t)), ...(me ? [{ user_id: me }] : [])]
}
export async function visibleTimesheet(ctx: Viewer, t: AccessTables): Promise<(row: Pick<TimesheetRow, 'user_id' | 'project_id'>) => boolean> {
  const scope = await timesheetScope(ctx, t)
  return (row) => matchesAny<TimesheetRow>(scope, row)
}

/** Zamanını onaylayabildiği projeler (kural 2): yöneticisi olduğu ya da bütün zaman kayıtlarına yetkili olduğu. */
async function managedScope(ctx: Viewer, t: AccessTables): Promise<Array<TableFilter<TimesheetRow>>> {
  if (isSystem(ctx) || (await ctx.can('project.timesheet.read-all'))) return [{}]
  const me = meOf(ctx)
  return [{ project_id: { in: me ? (await t.projects.find({ manager_user_id: me })).map((p) => p.id) : [] } }]
}
export async function managedTime(ctx: Viewer, t: AccessTables): Promise<(row: Pick<TimesheetRow, 'project_id'>) => boolean> {
  const scope = await managedScope(ctx, t)
  return (row) => matchesAny<TimesheetRow>(scope, row)
}

/** Kişi bu projede çalışabilir mi: görev atanır, zaman yazar. */
export async function worksOn(t: Pick<AccessTables, 'members'>, project: ProjectKey, userId: string): Promise<boolean> {
  return project.privacy === 'company' || project.manager_user_id === userId || !!(await t.members.findOne({ project_id: project.id, user_id: userId }))
}
