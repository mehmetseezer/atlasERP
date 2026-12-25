/**
 * Kayıt görünürlüğü (Modül Kitapçığı maintenance, İzinler: "ekibimin iş emirleri"). Kişi kendisine atanan, ekibine gelen
 * ve kimseye atanmamış iş emirlerini; kendi açtığı ve ekibinin ekipmanlarına gelen bildirimleri görür. Hepsi için
 * `read-all` gerekir; başkasının kaydı yokmuş gibi davranılır (404).
 */
import { matchesAny, type HandlerContext, type TableFilter } from '@atlas/sdk'
import type { RequestRow } from './request.ts'
import type { MaintenanceTables } from './tables.ts'
import type { WorkOrderRow } from './work-order-row.ts'

export const READ_ALL_ORDERS = 'maintenance.work-order.read-all'
export const READ_ALL_REQUESTS = 'maintenance.request.read-all'
type Viewer = Pick<HandlerContext, 'principal' | 'can'>
type TeamTables = Pick<MaintenanceTables, 'teams' | 'teamLines'>
export type AccessTables = TeamTables & Pick<MaintenanceTables, 'equipmentList'>

/** Üyesi ya da şefi olduğu ekipler */
export async function teamsOf(t: TeamTables, userId: string): Promise<string[]> {
  const [member, managed] = await Promise.all([t.teamLines.find({ user_id: userId }), t.teams.find({ manager_id: userId })])
  return [...new Set([...member.map((m) => m.team_id), ...managed.map((x) => x.id)])]
}

/** Bildirim gidecek kişiler: ekibin üyeleri ve şefi */
export async function teamPeople(t: TeamTables, teamId: string | null): Promise<{ manager: string | null; all: string[] }> {
  const team = teamId ? await t.teams.findOne({ id: teamId }) : undefined
  if (!team) return { manager: null, all: [] }
  const members = (await t.teamLines.find({ team_id: team.id })).map((m) => m.user_id)
  return { manager: team.manager_id, all: [...new Set([...members, ...(team.manager_id ? [team.manager_id] : [])])] }
}

export async function workOrderScope(ctx: Viewer, t: AccessTables): Promise<Array<TableFilter<WorkOrderRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL_ORDERS))) return [{}]
  const me = ctx.principal?.userId
  if (!me) return []
  return [{ technician_id: me }, { team_id: { in: await teamsOf(t, me) } }, { technician_id: null, team_id: null }]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleWorkOrder(ctx: Viewer, t: AccessTables): Promise<(row: Pick<WorkOrderRow, 'technician_id' | 'team_id'>) => boolean> {
  const scope = await workOrderScope(ctx, t)
  return (row) => matchesAny<WorkOrderRow>(scope, row)
}

export async function requestScope(ctx: Viewer, t: AccessTables): Promise<Array<TableFilter<RequestRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL_REQUESTS))) return [{}]
  const me = ctx.principal?.userId
  if (!me) return []
  const teams = new Set(await teamsOf(t, me))
  const equipment = teams.size ? (await t.equipmentList.find()).filter((e) => e.team_id && teams.has(e.team_id)).map((e) => e.id) : []
  return [{ reported_by_id: me }, { equipment_id: { in: equipment } }]
}
export async function visibleRequest(ctx: Viewer, t: AccessTables): Promise<(row: Pick<RequestRow, 'reported_by_id' | 'equipment_id'>) => boolean> {
  const scope = await requestScope(ctx, t)
  return (row) => matchesAny<RequestRow>(scope, row)
}
