/** Ekibe gelen bilete temsilci seçimi (Modül Kitapçığı helpdesk, kural 4). */
import { localDate, type HandlerContext } from '@atlas/sdk'
import type { HelpdeskServices } from './rows.ts'
import type { HelpdeskTables } from './tables.ts'

const ACTIVE = ['new', 'open', 'pending_customer']

/**
 * "Sırayla": en uzun süredir bilet almayan üye. "En az yüklü": bütün ekiplerdeki açık bileti en az olan üye; eşitlikte
 * yine sıra. İzinli ya da pasif kullanıcı atlanır. Uygun kimse yoksa bilet atanmamış kalır.
 */
export async function pickAssignee(t: HelpdeskTables, s: HelpdeskServices, ctx: HandlerContext, teamId: string | null): Promise<string | null> {
  const team = teamId ? await t.teams.findOne({ id: teamId }) : undefined
  if (!team || team.active !== 1 || team.assignment === 'manual') return null
  const [members, absent, colleagues] = await Promise.all([
    t.teamMembers.find({ team_id: team.id, takes_tickets: 1 }),
    s.absent(localDate(ctx.now())),
    s.colleagues(),
  ])
  const available = members.filter((m) => colleagues.has(m.user_id) && !absent.has(m.user_id))
  if (!available.length) return null
  const load = new Map<string, number>()
  if (team.assignment === 'least_loaded')
    for (const m of available) {
      const counts = await Promise.all(ACTIVE.map((status) => t.tickets.count({ assignee_id: m.user_id, status })))
      load.set(m.user_id, counts.reduce((a, b) => a + b, 0))
    }
  const turn = (m: (typeof available)[number]) => `${m.last_assigned_at ?? '0'}|${m.created_at}|${m.id}`
  const [next] = available.sort((a, b) => (load.get(a.user_id) ?? 0) - (load.get(b.user_id) ?? 0) || (turn(a) < turn(b) ? -1 : 1))
  await t.teamMembers.update({ id: next!.id }, { last_assigned_at: ctx.now().toISOString() })
  return next!.user_id
}
