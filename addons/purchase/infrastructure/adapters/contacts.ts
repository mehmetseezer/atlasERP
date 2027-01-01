/** Cari sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { NotFoundError, __ } from '@atlas/kernel'
import { allow, deny, type ExtensionRegistry, type QueryBus } from '@atlas/sdk'
import { GetPartner, PartnerDeleteCheck, PartnerMergeCheck, ListPartnerNames } from '@atlas/addon-contacts/contracts'
import type { Partners } from '../../application/ports/catalog.ts'
import type { PurchaseTables } from '../../application/tables.ts'

const addressText = (a: { line1: string; line2: string; postalCode: string } | undefined) => (a ? [a.line1, a.line2, a.postalCode].filter(Boolean).join(', ') : '')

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
          isSupplier: p.roles.includes('supplier'),
          countryCode: p.countryCode,
          currencyCode: p.currencyCode,
          paymentTermId: p.paymentTermSupplierId,
          incoterm: p.incoterm,
          riskStatus: p.riskStatus,
          email: p.email ?? '',
          taxNumber: p.taxNumber ?? '',
          address: addressText(p.addresses.find((a) => a.isDefault) ?? p.addresses[0]),
          people: p.people.map((x) => ({ id: x.id, name: x.name, isPrimary: x.isPrimary, email: x.email ?? '' })),
        }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    suppliers: (filter) => bus().ask(ListPartnerNames, { roles: ['supplier'], ...filter }),
  }
}

const OPEN_ORDER = new Set(['draft', 'pending_approval', 'confirmed'])
const listOf = (numbers: string[]) =>
  numbers.length > 3 ? __('{numbers} ve {count} belge daha', { numbers: numbers.slice(0, 3).join(', '), count: numbers.length - 3 }) : numbers.join(', ')

/**
 * Satın alma belgesi olan cari silinemez (geçmiş belgeler kimliğini korur); açık siparişi olan
 * cari birleştirilemez (contacts iş kuralı 7).
 */
export function registerPartnerChecks(extensions: ExtensionRegistry, t: PurchaseTables): void {
  extensions.decide(PartnerDeleteCheck, async ({ partnerId }) => {
    const used =
      (await t.orders.count({ supplier_id: partnerId })) + (await t.supplierPrices.count({ supplier_id: partnerId }))
    return used > 0 ? deny(__('Carinin satın alma kayıtları var; silmek yerine pasife alın.')) : allow
  })
  extensions.decide(PartnerMergeCheck, async ({ partnerId }) => {
    const open = (await t.orders.find({ supplier_id: partnerId }))
      .filter((o) => OPEN_ORDER.has(o.status))
      .map((o) => o.number)
    return open.length
      ? deny(__('Birleşecek carinin açık satın alma siparişleri var: {open}. Önce kapatın veya iptal edin.', { open: listOf(open) }))
      : allow
  })
}
