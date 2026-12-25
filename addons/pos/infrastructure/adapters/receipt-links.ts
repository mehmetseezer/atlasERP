/** Fişler: bağlı kayıtlar kendi modüllerinin sorgularıyla okunur (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import type { ReceiptLinks } from '../../application/receipt-links.ts'

export const receiptLinks = (bus: () => QueryBus): ReceiptLinks => ({
  choices: {
    baseUser: async () =>
      (await bus().ask(BaseListUsers, {})).map((d) => ({ value: d.id, label: d.name || d.id })),
    contactsPartner: async () =>
      (await bus().ask(ContactsListPartners, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })),
  },
})
