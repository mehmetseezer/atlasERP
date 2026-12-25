/** Vardiyalar: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { ListInvoices as FinanceListInvoices } from '@atlas/addon-finance/contracts'
import type { ShiftLinks } from '../../application/shift-links.ts'

export const shiftLinks = (bus: () => QueryBus): ShiftLinks => ({
  choices: {
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    financeInvoice: async () =>
      (await bus().ask(FinanceListInvoices, {})).map((d) => ({ value: d.id, label: [d.number, d.partnerName].filter(Boolean).join(' · ') || d.id })),
  },
})
