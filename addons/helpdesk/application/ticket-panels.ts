/**
 * Biletler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/ticket-panels.ts, görünüm resources/views/tickets/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { TicketMachine, TicketChannelOptions } from '../contracts/index.ts'
import { visibleTicket } from './access.ts'
import type { HelpdeskTables } from './tables.ts'
import { toTicket } from './ticket.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { partnerId: 'partner_id' } as const
type PanelField = keyof typeof COLUMNS
export interface TicketPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: helpdesk.ticket.read */
export const FindTicketsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, TicketPanelRow[]>(
  'helpdesk.find-tickets-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function ticketPanelQueryHandlers(t: HelpdeskTables) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, TicketPanelRow[]> = {
    query: FindTicketsForPanel,
    access: { permission: 'helpdesk.ticket.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(partnerId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await t.tickets.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleTicket(ctx, t))).slice(0, LIMIT)
      return (found).map(toTicket).map((d) => ({
        id: d.id,
        cells: [d.number, d.subject, TicketChannelOptions.find((o) => o.value === d.channel)?.label ?? '', d.requesterName, TicketMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
