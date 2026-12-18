/** Cari sözleşmeleri (Bölüm 4.4: yalnızca adapters/ içinden). */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetContactsSettings, GetPartner, ListPartners } from '@atlas/addon-contacts/contracts'
import type { Partners } from '../../application/ports/catalog.ts'

export function contactsPartners(bus: () => QueryBus): Partners {
  return {
    async get(id) {
      try {
        const p = await bus().ask(GetPartner, { id })
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          isActive: p.isActive,
          isCustomer: p.roles.includes('customer'),
          countryCode: p.countryCode,
          currencyCode: p.currencyCode,
          paymentTermId: p.paymentTermCustomerId,
          incoterm: p.incoterm,
          salesRepUserId: p.salesRepUserId,
          riskStatus: p.riskStatus,
          creditLimit: p.creditLimit,
          creditLimitCurrency: p.creditLimitCurrency,
          isDesignatedBuyer: p.isDesignatedBuyer,
          addresses: p.addresses.map((a) => ({
            id: a.id,
            type: a.type,
            isDefault: a.isDefault,
            text: [a.name, a.line1, a.line2, a.postalCode].filter(Boolean).join(', '),
          })),
          people: p.people.map((x) => ({ id: x.id, name: x.name, isPrimary: x.isPrimary })),
        }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    customers: async () =>
      (await bus().ask(ListPartners, { role: 'customer' })).map((p) => ({ id: p.id, code: p.code, name: p.name })),
    financeUsers: async () => [...(await bus().ask(GetContactsSettings, {})).riskNotifyUserIds],
  }
}
