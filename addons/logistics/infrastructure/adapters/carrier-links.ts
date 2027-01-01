/** Nakliyeciler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import type { CarrierLinks } from '../../application/carrier-links.ts'

export const carrierLinks = (bus: () => QueryBus): CarrierLinks => ({
  choices: {
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
