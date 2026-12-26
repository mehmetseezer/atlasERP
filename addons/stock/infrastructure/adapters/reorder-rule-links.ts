/** Yeniden sipariş kuralları: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListVariants as ProductListVariants } from '@atlas/addon-product/contracts'
import type { ReorderRuleLinks } from '../../application/reorder-rule-links.ts'

export const reorderRuleLinks = (bus: () => QueryBus): ReorderRuleLinks => ({
  choices: {
    productVariant: async () =>
      (await bus().ask(ProductListVariants, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
