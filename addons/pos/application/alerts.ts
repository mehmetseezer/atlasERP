/** Kasa bildirimleri (Modül Kitapçığı pos, "Bildirimler"): mağaza müdürü ve teknik sorumlu. */
import type { HandlerContext } from '@atlas/sdk'
import type { StoreRow } from './store.ts'

interface Alert {
  readonly kind: 'pos.cash-difference' | 'pos.ecr-failed' | 'pos.late-sync' | 'pos.shift-posting-failed'
  readonly title: string
  readonly body: string
  readonly link: string
}
export async function alert(ctx: HandlerContext, to: ReadonlyArray<string | null>, a: Alert): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length) await ctx.notifications.notify(users, { ...a, body: a.body.slice(0, 2000), includeActor: true })
}
export const managerAndTechnical = (s: StoreRow) => [s.manager_id, s.technical_user_id]
export const technical = (s: StoreRow) => [s.technical_user_id ?? s.manager_id]
