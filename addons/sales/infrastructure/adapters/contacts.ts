/** Cari sözleşmeleri (Bölüm 4.4: yalnızca adapters/ içinden). */
import { NotFoundError, __ } from '@atlas/kernel'
import { allow, deny, type ExtensionRegistry, type QueryBus } from '@atlas/sdk'
import {
  GetContactsSettings,
  GetPartner,
  PartnerDeleteCheck,
  PartnerMergeCheck,
  ListPartnerNames,
} from '@atlas/addon-contacts/contracts'
import type { Partners } from '../../application/ports/catalog.ts'
import type { SalesTables } from '../../application/rows.ts'

/** Satış belgesi açılabilen roller; potansiyel müşteri ilk onaylı siparişte müşteri olur (crm). */
const canBuy = (roles: readonly string[]) => roles.includes('customer') || roles.includes('prospect')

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
          isCustomer: canBuy(p.roles),
          countryCode: p.countryCode,
          currencyCode: p.currencyCode,
          paymentTermId: p.paymentTermCustomerId,
          incoterm: p.incoterm,
          salesRepUserId: p.salesRepUserId,
          groupId: p.groupId,
          email: p.email,
          taxNumber: p.taxNumber,
          taxIdMissing: !p.roles.includes('customer') && p.countryCode === 'TR' && (p.kind === 'company' ? !p.taxNumber || !p.taxOfficeId : !p.nationalId),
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
          people: p.people.map((x) => ({ id: x.id, name: x.name, isPrimary: x.isPrimary, email: x.email })),
        }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    customers: (filter) => bus().ask(ListPartnerNames, { roles: ['customer', 'prospect'], ...filter }),
    financeUsers: async () => [...(await bus().ask(GetContactsSettings, {})).riskNotifyUserIds],
  }
}

// --- Cari karar noktaları (contacts genişleme noktaları, PDF 11.2) ---------------------------

const OPEN_QUOTATION = new Set(['draft', 'sent'])
const OPEN_ORDER = new Set(['draft', 'pending_approval', 'on_hold', 'confirmed'])

const listOf = (numbers: string[]) =>
  numbers.length > 3 ? __('{numbers} ve {count} belge daha', { numbers: numbers.slice(0, 3).join(', '), count: numbers.length - 3 }) : numbers.join(', ')

/**
 * Satış belgesi olan cari silinemez (geçmiş belgeler kimliğini korur); açık teklif, sipariş veya
 * taslak iadesi olan cari birleştirilemez (contacts iş kuralı 7, kabul kriteri 4).
 */
export function registerPartnerChecks(extensions: ExtensionRegistry, t: SalesTables): void {
  extensions.decide(PartnerDeleteCheck, async ({ partnerId }) => {
    const used =
      (await t.quotations.count({ customer_id: partnerId })) +
      (await t.orders.count({ customer_id: partnerId })) +
      (await t.returns.count({ customer_id: partnerId }))
    return used > 0 ? deny(__('Carinin satış belgeleri var; silmek yerine pasife alın.')) : allow
  })
  extensions.decide(PartnerMergeCheck, async ({ partnerId }) => {
    const open = [
      ...(await t.quotations.find({ customer_id: partnerId })).filter((q) => OPEN_QUOTATION.has(q.status)),
      ...(await t.orders.find({ customer_id: partnerId })).filter((o) => OPEN_ORDER.has(o.status)),
      ...(await t.returns.find({ customer_id: partnerId })).filter((r) => r.status === 'draft'),
    ].map((d) => d.number)
    return open.length
      ? deny(__('Birleşecek carinin açık satış belgeleri var: {open}. Önce kapatın veya iptal edin.', { open: listOf(open) }))
      : allow
  })
}
