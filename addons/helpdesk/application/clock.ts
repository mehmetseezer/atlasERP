/** Biletin SLA saati: politika seçimi, hedef zamanlar, duraklama, uyarı ve aşım (Modül Kitapçığı helpdesk, kural 1-3). */
import { sourceText, translated } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { SlaBreachedV1 } from '../contracts/index.ts'
import { addWork, alertsOf, DEFAULT_HOURS, pickPolicy, WARN_RATIO, workBetween, type SlaTarget, type WorkHours } from '../domain/sla.ts'
import type { ClockRow, HelpdeskServices, TicketRow } from './rows.ts'
import type { SlaPolicyRow } from './sla-policy.ts'
import type { HelpdeskTables } from './tables.ts'

const DAY = 86_400_000
const SPAN_DAYS = 180
/** En uzun hedef: bundan sonrası için saat işlemez */
const MAX_SPANS = 20
export const TARGET_LABELS: Readonly<Record<SlaTarget, string>> = translated({ first_response: 'İlk yanıt', resolution: 'Çözüm' })

const iso = (ms: number) => new Date(ms).toISOString()
const dayOf = (ms: number) => localDate(new Date(ms))

/** Politikanın saati: mesai dışında da işliyorsa düz süre, değilse ekibin mesaisi. */
function measureOf(s: HelpdeskServices, policy: SlaPolicyRow, hours: WorkHours) {
  if (policy.around_the_clock === 1) return { after: (from: number, ms: number) => Promise.resolve<number | undefined>(from + ms), between: (from: number, to: number) => Promise.resolve(Math.max(0, to - from)) }
  return {
    async after(from: number, ms: number): Promise<number | undefined> {
      let left = ms
      for (let i = 0, start = from; i < MAX_SPANS; i++, start += SPAN_DAYS * DAY) {
        const days = await s.calendar(dayOf(start), dayOf(start + (SPAN_DAYS - 1) * DAY))
        const result = addWork(from, left, days, hours)
        if ('at' in result) return result.at
        left = result.left
      }
      return undefined
    },
    async between(from: number, to: number): Promise<number> {
      let total = 0
      for (let start = from; dayOf(start) <= dayOf(to); start += SPAN_DAYS * DAY) {
        const last = Math.min(to, start + (SPAN_DAYS - 1) * DAY)
        total += workBetween(from, to, await s.calendar(dayOf(start), dayOf(last)), hours)
        if (last === to) break
      }
      return total
    },
  }
}

async function hoursOf(t: HelpdeskTables, teamId: string | null): Promise<WorkHours> {
  const team = teamId ? await t.teams.findOne({ id: teamId }) : undefined
  return team ? { start: team.work_start, end: team.work_end } : DEFAULT_HOURS
}

async function choose(t: HelpdeskTables, ticket: TicketRow, groupId: string | null): Promise<string | null> {
  const policies = await t.slaPolicies.find({ active: 1 }, { orderBy: [['code', 'asc']] })
  return pickPolicy(policies, { priority: ticket.priority, category_id: ticket.category_id, partner_group_id: groupId })?.id ?? null
}

/** Hedefler, biletin açılışından ve duraklamalarda geçen süreden yeniden hesaplanır. */
async function dues(t: HelpdeskTables, s: HelpdeskServices, clock: ClockRow, ticket: TicketRow): Promise<Partial<ClockRow>> {
  const policy = clock.policy_id ? await t.slaPolicies.findOne({ id: clock.policy_id }) : undefined
  if (!policy) return { first_response_due: null, first_response_warn_at: null, resolution_due: null, resolution_warn_at: null }
  const measure = measureOf(s, policy, await hoursOf(t, ticket.team_id))
  const at = async (minutes: number) => {
    const found = await measure.after(Date.parse(clock.started_at), minutes * 60_000 + clock.paused_seconds * 1000)
    return found === undefined ? null : iso(found)
  }
  return {
    // Verilmiş ilk yanıtın hedefi sonradan değişmez
    ...(clock.first_responded_at
      ? {}
      : { first_response_due: await at(policy.first_response_minutes), first_response_warn_at: await at(policy.first_response_minutes * WARN_RATIO) }),
    resolution_due: await at(policy.resolution_minutes),
    resolution_warn_at: await at(policy.resolution_minutes * WARN_RATIO),
  }
}

export async function openClock(t: HelpdeskTables, s: HelpdeskServices, ctx: HandlerContext, ticket: TicketRow): Promise<void> {
  const groupId = ticket.partner_id ? await s.groupOf(ticket.partner_id) : null
  const clock: ClockRow = {
    id: ctx.newId(),
    company_id: ticket.company_id,
    ticket_id: ticket.id,
    policy_id: await choose(t, ticket, groupId),
    partner_group_id: groupId,
    started_at: ticket.created_at,
    first_response_due: null,
    first_response_warn_at: null,
    first_responded_at: null,
    first_response_warned: 0,
    first_response_breached: 0,
    resolution_due: null,
    resolution_warn_at: null,
    resolved_at: null,
    resolution_warned: 0,
    resolution_breached: 0,
    paused_at: null,
    paused_seconds: 0,
    closed_at: null,
  }
  await t.clocks.insert({ ...clock, ...(await dues(t, s, clock, ticket)) })
}

/** Zamanı gelen uyarı ve aşımları işler, ilgililere bildirir. Aşım geri alınmaz. */
export async function raiseAlerts(t: HelpdeskTables, ctx: HandlerContext, clock: ClockRow, ticket: TicketRow): Promise<ClockRow> {
  const alerts = alertsOf(clock, ctx.now().toISOString())
  if (!alerts.length) return clock
  const lead = ticket.team_id ? ((await t.teams.findOne({ id: ticket.team_id }))?.lead_user_id ?? null) : null
  const patch: Partial<ClockRow> = {}
  for (const { target, kind, dueAt } of alerts) {
    patch[`${target}_warned`] = 1
    if (kind === 'breach') {
      patch[`${target}_breached`] = 1
      ctx.publish(SlaBreachedV1, { ticketId: ticket.id, target, dueAt }, { aggregateId: ticket.id })
    }
    // Aşım ekip liderine, lider yoksa temsilciye; yaklaşan süre ikisine de gider.
    const users = [...new Set((kind === 'breach' ? [lead ?? ticket.assignee_id] : [ticket.assignee_id, lead]).filter((x): x is string => !!x))]
    if (users.length)
      await ctx.notifications.notify(users, {
        kind: kind === 'breach' ? 'helpdesk.sla-breached' : 'helpdesk.sla-warning',
        title: sourceText('{target} süresi {kind}', { target: TARGET_LABELS[target], kind: kind === 'breach' ? sourceText('aşıldı') : sourceText('dolmak üzere') }),
        body: `${ticket.number} · ${ticket.subject}`,
        link: `/helpdesk/tickets/${ticket.id}`,
        resource: { type: 'helpdesk.ticket', id: ticket.id },
      })
  }
  await t.clocks.update({ id: clock.id }, patch)
  return { ...clock, ...patch }
}

/** Müşteriye görünen ilk temsilci yanıtı ilk yanıt süresini durdurur (kural 2). */
export async function markFirstResponse(t: HelpdeskTables, ctx: HandlerContext, ticket: TicketRow): Promise<void> {
  const found = await t.clocks.lockForUpdate({ ticket_id: ticket.id })
  if (!found || found.first_responded_at) return
  const clock = await raiseAlerts(t, ctx, found, ticket)
  await t.clocks.update({ id: clock.id }, { first_responded_at: ctx.now().toISOString() })
}

/** Biletteki değişikliği saate işler: durum duraklatır ya da durdurur; politika koşulları ve ekip hedefi değiştirir. */
export async function syncClock(t: HelpdeskTables, s: HelpdeskServices, ctx: HandlerContext, before: TicketRow, after: TicketRow): Promise<void> {
  const found = await t.clocks.lockForUpdate({ ticket_id: after.id })
  if (!found) return
  const clock = await raiseAlerts(t, ctx, found, before)
  const now = ctx.now()
  const patch: Partial<ClockRow> = {}
  const policy = clock.policy_id ? await t.slaPolicies.findOne({ id: clock.policy_id }) : undefined
  if (before.status !== after.status) {
    const done = ['resolved', 'closed', 'cancelled'].includes(after.status)
    const held = done || (after.status === 'pending_customer' && policy?.pause_on_pending !== 0)
    if (held && !clock.paused_at) patch.paused_at = now.toISOString()
    if (!held && clock.paused_at) {
      const worked = policy ? await measureOf(s, policy, await hoursOf(t, before.team_id)).between(Date.parse(clock.paused_at), now.getTime()) : 0
      patch.paused_at = null
      patch.paused_seconds = clock.paused_seconds + Math.round(worked / 1000)
    }
    if (done && !clock.resolved_at) patch.resolved_at = now.toISOString()
    if (!done) patch.resolved_at = null
    if (after.status === 'closed') patch.closed_at = now.toISOString()
  }
  if (before.partner_id !== after.partner_id) patch.partner_group_id = after.partner_id ? await s.groupOf(after.partner_id) : null
  if (before.partner_id !== after.partner_id || before.priority !== after.priority || before.category_id !== after.category_id)
    patch.policy_id = await choose(t, after, patch.partner_group_id !== undefined ? patch.partner_group_id : clock.partner_group_id)
  const next = { ...clock, ...patch }
  const moved = next.paused_seconds !== clock.paused_seconds || next.policy_id !== clock.policy_id || before.team_id !== after.team_id
  if (moved && !next.resolved_at) {
    Object.assign(patch, await dues(t, s, next, after))
    // Hedef ileri kaydıysa eski hedefin uyarısı yenisini susturmaz.
    for (const target of ['first_response', 'resolution'] as const)
      if (clock[`${target}_warned`] === 1 && (patch[`${target}_warn_at`] ?? '') > now.toISOString()) patch[`${target}_warned`] = 0
  }
  if (Object.keys(patch).length) await t.clocks.update({ id: clock.id }, patch)
}
