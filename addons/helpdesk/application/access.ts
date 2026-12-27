/**
 * Bilet görünürlüğü (Modül Kitapçığı helpdesk, İzinler): kişi kendisine atanan, ekiplerine gelen, kendisinin açtığı ve
 * henüz kimseye ait olmayan biletleri görür. Hepsi için `helpdesk.ticket.read-all` gerekir; başkasının bileti yokmuş
 * gibi davranılır (404).
 */
import { ValidationError, __ } from '@atlas/kernel'
import { matchesAny, type HandlerContext, type TableFilter } from '@atlas/sdk'
import type { HelpdeskTables } from './tables.ts'
import type { TicketRow } from './rows.ts'

export type AccessTables = Pick<HelpdeskTables, 'teamMembers' | 'teams'>
type Viewer = Pick<HandlerContext, 'principal' | 'can'>
const ASSIGN = 'helpdesk.ticket.assign'

export async function teamsOf(t: AccessTables, userId: string): Promise<Set<string>> {
  const [memberships, led] = await Promise.all([t.teamMembers.find({ user_id: userId }), t.teams.find({ lead_user_id: userId })])
  return new Set([...memberships.map((m) => m.team_id), ...led.map((x) => x.id)])
}

export async function ticketScope(ctx: Viewer, t: AccessTables): Promise<Array<TableFilter<TicketRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can('helpdesk.ticket.read-all'))) return [{}]
  const me = ctx.principal?.userId
  if (!me) return []
  const teams = [...(await teamsOf(t, me))]
  return [{ assignee_id: me }, { created_by: me }, { team_id: { in: teams } }, { team_id: null, assignee_id: null }]
}
/** Aynı kural, okunmuş bilette */
export async function visibleTicket(
  ctx: Viewer,
  t: AccessTables
): Promise<(row: Pick<TicketRow, 'assignee_id' | 'team_id' | 'created_by'>) => boolean> {
  const scope = await ticketScope(ctx, t)
  return (row) => matchesAny<TicketRow>(scope, row)
}

/** Menüdeki hazır listeler; kapanan ve iptal edilen biletler yalnızca `all` listesindedir. */
export async function ticketList(ctx: Viewer, t: AccessTables, list: 'all' | 'mine' | 'team' | 'unassigned'): Promise<TableFilter<TicketRow>> {
  if (list === 'all') return {}
  const open = { status: { notIn: ['closed', 'cancelled'] } }
  const me = ctx.principal?.userId ?? ''
  if (list === 'mine') return { ...open, assignee_id: me }
  if (list === 'unassigned') return { ...open, assignee_id: null }
  return { ...open, team_id: { in: [...(await teamsOf(t, me))] } }
}

/** Bileti kendine almak serbesttir; başkasına vermek ya da başkasından almak izin ister. */
export async function assertAssignable(ctx: Viewer, next: string | null, before: string | null): Promise<void> {
  const me = ctx.principal?.userId ?? null
  if (next === before || ctx.principal?.kind === 'system' || (next === me && !before) || (before === me && !next) || (await ctx.can(ASSIGN))) return
  throw new ValidationError(__('Geçersiz girdi'), [{ path: 'assigneeId', message: __('bileti başkasına vermek ya da başkasından almak için atama izni gerekir') }])
}
