/** İş merkezleri: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import type { WorkcenterLinks } from '../../application/workcenter-links.ts'

export const workcenterLinks = (bus: () => QueryBus): WorkcenterLinks => ({
  choices: {
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, { role: 'supplier' })).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
