/** Projeler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListPartnerNames as ContactsListPartnerNames } from '@atlas/addon-contacts/contracts'
import { ListTaxes as BaseListTaxes, ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import type { ProjectLinks } from '../../application/project-links.ts'

export const projectLinks = (bus: () => QueryBus): ProjectLinks => ({
  choices: {
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartnerNames, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    baseTax: async () =>
      (await bus().ask(BaseListTaxes, {})).filter((d) => d.type === 'vat').map((d) => ({ value: d.id, label: d.name || d.id })),
  },
})
