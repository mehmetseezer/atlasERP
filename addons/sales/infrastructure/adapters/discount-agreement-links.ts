/** İskonto anlaşmaları: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListPartnerGroups as ContactsListPartnerGroups, ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import { ListCategories as ProductListCategories, ListVariants as ProductListVariants } from '@atlas/addon-product/contracts'
import type { DiscountAgreementLinks } from '../../application/discount-agreement-links.ts'

export const discountAgreementLinks = (bus: () => QueryBus): DiscountAgreementLinks => ({
  choices: {
    contactsPartnerGroup: async () =>
      (await bus().ask(ContactsListPartnerGroups, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    productCategory: async () =>
      (await bus().ask(ProductListCategories, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    productVariant: async () =>
      (await bus().ask(ProductListVariants, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
