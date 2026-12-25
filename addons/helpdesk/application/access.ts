/**
 * Bilet görünürlüğü (Modül Kitapçığı helpdesk, İzinler): kişi kendisine atanan, ekiplerine gelen, kendisinin açtığı ve
 * henüz kimseye ait olmayan biletleri görür. Hepsi için `helpdesk.ticket.read-all` gerekir; başkasının bileti yokmuş
 * gibi davranılır (404).
 */
import { ValidationError } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import type { HelpdeskTables } from './tables.ts'
import type { TicketRow } from './rows.ts'

export type AccessTables = Pick<HelpdeskTables, 'teamMembers' | 'teams'>
type Viewer = Pick<HandlerContext, 'principal' | 'can'>
const ASSIGN = 'helpdesk.ticket.assign'

export async function teamsOf(t: AccessTables, userId: string): Promise<Set<string>> {
  const [memberships, led] = await Promise.all([t.teamMembers.find({ user_id: userId }), t.teams.find({ lead_user_id: userId })])
  return new Set([...memberships.map((m) => m.team_id), ...led.map((x) => x.id)])
}

export async function visibleTicket(
  ctx: Viewer,
  t: AccessTables
): Promise<(row: Pick<TicketRow, 'assignee_id' | 'team_id' | 'created_by'>) => boolean> {
  if (ctx.principal?.kind === 'system' || (await ctx.can('helpdesk.ticket.read-all'))) return () => true
  const me = ctx.principal?.userId
  if (!me) return () => false
  const teams = await teamsOf(t, me)
  return (row) => row.assignee_id === me || row.created_by === me || (row.team_id ? teams.has(row.team_id) : !row.assignee_id)
}

/** Bileti kendine almak serbesttir; başkasına vermek ya da başkasından almak izin ister. */
export async function assertAssignable(ctx: Viewer, next: string | null, before: string | null): Promise<void> {
  const me = ctx.principal?.userId ?? null
  if (next === before || ctx.principal?.kind === 'system' || (next === me && !before) || (before === me && !next) || (await ctx.can(ASSIGN))) return
  throw new ValidationError('Geçersiz girdi', [{ path: 'assigneeId', message: 'bileti başkasına vermek ya da başkasından almak için atama izni gerekir' }])
}
