/** Biletler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import { ListColleagues } from '@atlas/addon-base/contracts'
import type { TicketRefs } from '../../application/ticket.ts'
import type { HelpdeskTables } from '../../application/tables.ts'

export const ticketRefs = (t: Pick<HelpdeskTables, 'categories' | 'teams' | 'tickets'>, bus: () => QueryBus): TicketRefs => ({
  partnerId: (id) => bus().ask(ContactsGetPartner, { id }),
  categoryId: (id) => t.categories.findOne({ id }),
  teamId: (id) => t.teams.findOne({ id }),
  assigneeId: async (id) => (await bus().ask(ListColleagues, {})).find((u) => u.id === id),
  relatedTicketId: (id) => t.tickets.findOne({ id }),
})
