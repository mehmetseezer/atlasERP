/** Bekleyen edinimler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListVendorBills as FinanceListVendorBills } from '@atlas/addon-finance/contracts'
import type { PendingAcquisitionLinks } from '../../application/pending-acquisition-links.ts'

export const pendingAcquisitionLinks = (bus: () => QueryBus): PendingAcquisitionLinks => ({
  choices: {
    financeVendorBill: async () =>
      (await bus().ask(FinanceListVendorBills, {})).map((d) => ({ value: d.id, label: [d.number, d.partnerName].filter(Boolean).join(' · ') || d.id })),
  },
})
