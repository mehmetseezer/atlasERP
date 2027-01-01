/** Taşıma işleri: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { ListInvoices as FinanceListInvoices } from '@atlas/addon-finance/contracts'
import type { OrderLinks } from '../../application/order-links.ts'

export const orderLinks = (bus: () => QueryBus): OrderLinks => ({
  choices: {
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    financeInvoice: async () =>
      (await bus().ask(FinanceListInvoices, {})).map((d) => ({ value: d.id, label: [d.number, d.partnerName].filter(Boolean).join(' · ') || d.id })),
  },
})
