/** SLA politikaları: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListPartnerGroups as ContactsListPartnerGroups } from '@atlas/addon-contacts/contracts'
import type { SlaPolicyLinks } from '../../application/sla-policy-links.ts'

export const slaPolicyLinks = (bus: () => QueryBus): SlaPolicyLinks => ({
  choices: {
    contactsPartnerGroup: async () =>
      (await bus().ask(ContactsListPartnerGroups, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
