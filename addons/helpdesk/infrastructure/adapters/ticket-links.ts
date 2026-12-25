/** Biletler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import { ListColleagues } from '@atlas/addon-base/contracts'
import type { TicketLinks } from '../../application/ticket-links.ts'

export const ticketLinks = (bus: () => QueryBus): TicketLinks => ({
  choices: {
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    baseUser: async () =>
      (await bus().ask(ListColleagues, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
  },
})
