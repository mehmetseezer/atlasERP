/** Adaylar: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListTaxOffices as BaseListTaxOffices, ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { ListPartnerNames as ContactsListPartnerNames } from '@atlas/addon-contacts/contracts'
import type { LeadLinks } from '../../application/lead-links.ts'

export const leadLinks = (bus: () => QueryBus): LeadLinks => ({
  choices: {
    baseTaxOffice: async () =>
      (await bus().ask(BaseListTaxOffices, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartnerNames, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
