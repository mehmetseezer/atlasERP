/** Satış ekibi üyeliği: belge görünürlüğü ve belgenin ekibi bu iki soruyla bulunur. */
import type { SalesTables } from './rows.ts'

export type TeamTables = Pick<SalesTables, 'teams' | 'teamLines'>

/** Kişinin yönettiği etkin ekiplerin üyeleri. */
export async function ledUserIds(t: TeamTables, userId: string): Promise<string[]> {
  const teams = await t.teams.find({ leader_id: userId, active: 1 })
  if (!teams.length) return []
  return (await t.teamLines.select({ where: { team_id: { in: teams.map((x) => x.id) } } })).map((l) => l.user_id)
}

/** Kişi → etkin ekibi. Lider başka ekibin üyesi değilse yönettiği (kodu en küçük) ekipten sayılır. */
export async function teamByUser(t: TeamTables): Promise<Map<string, string>> {
  const teams = await t.teams.find({ active: 1 }, { orderBy: [['code', 'asc']] })
  const active = new Set(teams.map((x) => x.id))
  const map = new Map((await t.teamLines.find({})).filter((l) => active.has(l.team_id)).map((l) => [l.user_id, l.team_id]))
  for (const x of teams) if (x.leader_id && !map.has(x.leader_id)) map.set(x.leader_id, x.id)
  return map
}

export async function teamIdOf(t: TeamTables, userId: string | null | undefined): Promise<string | null> {
  return userId ? ((await teamByUser(t)).get(userId) ?? null) : null
}
