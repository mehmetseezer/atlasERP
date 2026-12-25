/** Muayeneler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListVariants as ProductListVariants } from '@atlas/addon-product/contracts'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import type { InspectionLinks } from '../../application/inspection-links.ts'

export const inspectionLinks = (bus: () => QueryBus): InspectionLinks => ({
  choices: {
    productVariant: async () =>
      (await bus().ask(ProductListVariants, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
  },
})
