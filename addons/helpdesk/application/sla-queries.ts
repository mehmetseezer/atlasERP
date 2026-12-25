/** Biletlerin SLA durumu ve zamanlanmış denetim: uyarı, aşım ve çözülen biletin kapanması. */
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTicketSlas, RunSweep, type TicketSlaDto } from '../contracts/index.ts'
import { alertsOf } from '../domain/sla.ts'
import { ticketScope } from './access.ts'
import { raiseAlerts } from './clock.ts'
import { changeTicket, type HelpdeskDeps } from './flow.ts'
import { loadSettings } from './settings.ts'

const DAY = 86_400_000

export function slaQueryHandlers({ t }: HelpdeskDeps) {
  const list: QueryHandlerRegistration<{ ticketId?: string; ticketIds?: readonly string[] }, TicketSlaDto[]> = {
    query: ListTicketSlas,
    access: { permission: 'helpdesk.ticket.read' },
    validate(input) {
      const r = new InputReader(input)
      const ticketId = r.text('ticketId', { pattern: ID })
      const ticketIds = r.has('ticketIds') ? r.list('ticketIds', { pattern: ID }) : undefined
      r.done()
      return { ...(ticketId ? { ticketId } : {}), ...(ticketIds ? { ticketIds } : {}) }
    },
    async handle({ ticketId, ticketIds }, ctx) {
      const wanted = ticketId ? [ticketId] : ticketIds
      const tickets = await t.tickets.select({ where: wanted ? { id: { in: wanted } } : {}, anyOf: [await ticketScope(ctx, t)] })
      const ids = new Set(tickets.map((x) => x.id))
      const names = new Map((await t.slaPolicies.find({})).map((p) => [p.id, p.name]))
      return (await t.clocks.select({ where: wanted ? { ticket_id: { in: wanted } } : {} }))
        .filter((c) => ids.has(c.ticket_id))
        .map((c) => ({
          ticketId: c.ticket_id,
          policyName: names.get(c.policy_id ?? '') ?? '',
          firstResponseDue: c.first_response_due,
          firstRespondedAt: c.first_responded_at,
          firstResponseBreached: c.first_response_breached === 1,
          resolutionDue: c.resolution_due,
          resolvedAt: c.resolved_at,
          resolutionBreached: c.resolution_breached === 1,
          paused: c.paused_at !== null,
        }))
    },
  }
  return [list]
}

export function sweepCommandHandler(d: HelpdeskDeps): CommandHandlerRegistration<Record<string, never>, { alerted: number; closed: number }> {
  const { t } = d
  return {
    command: RunSweep,
    access: { permission: 'helpdesk.ticket.update' },
    async handle(_input, ctx) {
      const now = ctx.now().toISOString()
      let [alerted, closed] = [0, 0]
      for (const clock of await t.clocks.find({ resolved_at: null })) {
        if (!alertsOf(clock, now).length) continue
        const ticket = await t.tickets.findOne({ id: clock.ticket_id })
        if (!ticket) continue
        await raiseAlerts(t, ctx, clock, ticket)
        alerted++
      }
      const { autoCloseDays } = await loadSettings(t.settings)
      if (autoCloseDays > 0) {
        const limit = new Date(ctx.now().getTime() - autoCloseDays * DAY).toISOString()
        for (const ticket of await t.tickets.find({ status: 'resolved' })) {
          const clock = await t.clocks.findOne({ ticket_id: ticket.id })
          if (!clock?.resolved_at || clock.resolved_at > limit) continue
          await changeTicket(d, ctx, ticket, { status: 'closed' }, 'close')
          closed++
        }
      }
      return { alerted, closed }
    },
  }
}
