/** Elden çıkarmalar: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListInvoices as FinanceListInvoices } from '@atlas/addon-finance/contracts'
import type { DisposalLinks } from '../../application/disposal-links.ts'

export const disposalLinks = (bus: () => QueryBus): DisposalLinks => ({
  choices: {
    financeInvoice: async () =>
      (await bus().ask(FinanceListInvoices, {})).map((d) => ({ value: d.id, label: [d.number, d.partnerName].filter(Boolean).join(' · ') || d.id })),
  },
})
