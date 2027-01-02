/** Hat fiyatları: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import type { RateLinks } from '../../application/rate-links.ts'

export const rateLinks = (bus: () => QueryBus): RateLinks => ({
  choices: {
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
