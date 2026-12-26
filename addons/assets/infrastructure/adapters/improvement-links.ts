/** Değer artışları: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListVendorBills as FinanceListVendorBills } from '@atlas/addon-finance/contracts'
import type { ImprovementLinks } from '../../application/improvement-links.ts'

export const improvementLinks = (bus: () => QueryBus): ImprovementLinks => ({
  choices: {
    financeVendorBill: async () =>
      (await bus().ask(FinanceListVendorBills, {})).map((d) => ({ value: d.id, label: [d.number, d.partnerName].filter(Boolean).join(' · ') || d.id })),
  },
})
