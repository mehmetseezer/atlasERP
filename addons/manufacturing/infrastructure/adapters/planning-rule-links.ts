/** Planlama kuralları: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListVariants as ProductListVariants } from '@atlas/addon-product/contracts'
import { ListWarehouses as StockListWarehouses } from '@atlas/addon-stock/contracts'
import type { PlanningRuleLinks } from '../../application/planning-rule-links.ts'

export const planningRuleLinks = (bus: () => QueryBus): PlanningRuleLinks => ({
  choices: {
    productVariant: async () =>
      (await bus().ask(ProductListVariants, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    stockWarehouse: async () =>
      (await bus().ask(StockListWarehouses, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
