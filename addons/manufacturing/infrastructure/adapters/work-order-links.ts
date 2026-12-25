/** İş emirleri: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListVariants as ProductListVariants } from '@atlas/addon-product/contracts'
import { ListWarehouses as StockListWarehouses } from '@atlas/addon-stock/contracts'
import type { WorkOrderLinks } from '../../application/work-order-links.ts'

export const workOrderLinks = (bus: () => QueryBus): WorkOrderLinks => ({
  choices: {
    productVariant: async () =>
      (await bus().ask(ProductListVariants, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    stockWarehouse: async () =>
      (await bus().ask(StockListWarehouses, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
