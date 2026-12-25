/** Mağazalar: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListWarehouses as StockListWarehouses } from '@atlas/addon-stock/contracts'
import { ListPricelists as ProductListPricelists } from '@atlas/addon-product/contracts'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import type { StoreLinks } from '../../application/store-links.ts'

export const storeLinks = (bus: () => QueryBus): StoreLinks => ({
  choices: {
    stockWarehouse: async () =>
      (await bus().ask(StockListWarehouses, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    productPricelist: async () =>
      (await bus().ask(ProductListPricelists, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
  },
})
