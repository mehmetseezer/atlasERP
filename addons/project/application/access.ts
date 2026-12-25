/**
 * Görünürlük (Modül Kitapçığı project, kural 9 ve kabul 5). Ekip gizlilikli projeyi yöneticisi, ekip üyeleri ve
 * `project.project.read-all` izni olanlar görür; başkasına kayıt yokmuş gibi davranılır (404).
 */
import type { HandlerContext } from '@atlas/sdk'
import type { AccessTables, MemberRow, ProjectRow, TaskRow, TimesheetRow } from './rows.ts'

export type Viewer = Pick<HandlerContext, 'principal' | 'can'>
type ProjectKey = Pick<ProjectRow, 'id' | 'manager_user_id' | 'privacy'>

const isSystem = (ctx: Viewer) => ctx.principal?.kind === 'system'
/** Hiçbir projeyle eşleşmeyen kimlik: oturumsuz çağrı hiçbir ekipte değildir. */
const meOf = (ctx: Viewer) => ctx.principal?.userId ?? ''

export async function visibleProject(ctx: Viewer, t: AccessTables): Promise<(row: ProjectKey) => boolean> {
  if (isSystem(ctx) || (await ctx.can('project.project.read-all'))) return () => true
  const me = meOf(ctx)
  const teams = new Set((await t.members.find({ user_id: me })).map((m) => m.project_id))
  return (row) => row.privacy === 'company' || row.manager_user_id === me || teams.has(row.id)
}

async function visibleProjectIds(ctx: Viewer, t: AccessTables): Promise<Set<string>> {
  return new Set((await t.projects.find({})).filter(await visibleProject(ctx, t)).map((p) => p.id))
}

export async function visibleMember(ctx: Viewer, t: AccessTables): Promise<(row: Pick<MemberRow, 'project_id'>) => boolean> {
  const ids = await visibleProjectIds(ctx, t)
  return (row) => ids.has(row.project_id)
}

/** Görev, projesini görenlere açıktır; `project.task.read-all` proje ayırt etmez. */
export async function visibleTask(ctx: Viewer, t: AccessTables): Promise<(row: Pick<TaskRow, 'project_id'>) => boolean> {
  if (isSystem(ctx) || (await ctx.can('project.task.read-all'))) return () => true
  const ids = await visibleProjectIds(ctx, t)
  return (row) => ids.has(row.project_id)
}

/** Kişi kendi zamanını, proje yöneticisi projesinin zamanını görür; hepsi için `project.timesheet.read-all` gerekir. */
export async function visibleTimesheet(ctx: Viewer, t: AccessTables): Promise<(row: Pick<TimesheetRow, 'user_id' | 'project_id'>) => boolean> {
  const managed = await managedTime(ctx, t)
  const me = meOf(ctx)
  return (row) => (!!me && row.user_id === me) || managed(row)
}

/** Zamanını onaylayabildiği projeler (kural 2): yöneticisi olduğu ya da bütün zaman kayıtlarına yetkili olduğu. */
export async function managedTime(ctx: Viewer, t: AccessTables): Promise<(row: Pick<TimesheetRow, 'project_id'>) => boolean> {
  if (isSystem(ctx) || (await ctx.can('project.timesheet.read-all'))) return () => true
  const me = meOf(ctx)
  const ids = new Set(me ? (await t.projects.find({ manager_user_id: me })).map((p) => p.id) : [])
  return (row) => ids.has(row.project_id)
}

/** Kişi bu projede çalışabilir mi: görev atanır, zaman yazar. */
export async function worksOn(t: Pick<AccessTables, 'members'>, project: ProjectKey, userId: string): Promise<boolean> {
  return project.privacy === 'company' || project.manager_user_id === userId || !!(await t.members.findOne({ project_id: project.id, user_id: userId }))
}
