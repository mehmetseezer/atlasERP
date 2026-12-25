/** Kontrol planları: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListCategories as ProductListCategories, ListProducts as ProductListProducts } from '@atlas/addon-product/contracts'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import type { PlanLinks } from '../../application/plan-links.ts'

export const planLinks = (bus: () => QueryBus): PlanLinks => ({
  choices: {
    productProduct: async () =>
      (await bus().ask(ProductListProducts, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    productCategory: async () =>
      (await bus().ask(ProductListCategories, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
  },
})
