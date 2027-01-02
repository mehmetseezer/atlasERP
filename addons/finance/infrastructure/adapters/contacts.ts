/** Cari sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { NotFoundError, __ } from '@atlas/kernel'
import { allow, deny, type ExtensionRegistry, type CommandBus, type QueryBus } from '@atlas/sdk'
import {
  GetPartner,
  ListPartnerBankAccounts,
  ListPartnerNames,
  ListPartners,
  PartnerDeleteCheck,
  PartnerMergeCheck,
  SetPartnerRiskStatus,
} from '@atlas/addon-contacts/contracts'
import type { Partners } from '../../application/ports/catalog.ts'
import type { FinanceTables } from '../../application/tables.ts'

export function contactsPartners(bus: () => QueryBus, commands: () => CommandBus): Partners {
  return {
    async get(id) {
      try {
        const p = await bus().ask(GetPartner, { id })
        const address =
          p.addresses.find((a) => a.type === 'invoice' && a.isDefault) ??
          p.addresses.find((a) => a.type === 'invoice') ??
          p.addresses.find((a) => a.isDefault) ??
          p.addresses[0]
        const person = p.people.find((x) => x.roles.includes('accounting')) ?? p.people.find((x) => x.isPrimary)
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          isActive: p.isActive,
          roles: p.roles,
          currencyCode: p.currencyCode,
          paymentTermCustomerId: p.paymentTermCustomerId,
          paymentTermSupplierId: p.paymentTermSupplierId,
          isDesignatedBuyer: p.isDesignatedBuyer,
          salesRepUserId: p.salesRepUserId,
          riskStatus: p.riskStatus,
          email: p.email,
          phone: p.phone,
          creditLimit: p.creditLimit,
          creditLimitCurrency: p.creditLimitCurrency,
          accountant: person ? { name: person.name, email: person.email, phone: person.mobile || person.phone } : null,
          taxProfile: {
            kind: p.kind,
            name: p.name,
            countryCode: p.countryCode,
            taxNumber: p.taxNumber,
            nationalId: p.nationalId,
            taxOfficeId: p.taxOfficeId,
            foreignTaxId: p.foreignTaxId,
            isDesignatedBuyer: p.isDesignatedBuyer,
          },
          hasInvoiceAddress: p.addresses.some((a) => a.type === 'invoice'),
          invoiceAddress: address
            ? {
                line1: address.line1,
                line2: address.line2,
                districtId: address.districtId,
                cityCode: address.cityCode,
                postalCode: address.postalCode,
                countryCode: address.countryCode,
              }
            : {},
        }
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    list: (role) => bus().ask(ListPartnerNames, role ? { roles: [role] } : {}),
    names: (filter) => bus().ask(ListPartnerNames, filter),
    phones: async () => new Map((await bus().ask(ListPartners, { includeInactive: true })).map((p) => [p.id, p.phone])),
    bankAccounts: (ids) => bus().ask(ListPartnerBankAccounts, ids ? { ids } : {}),
    async block(id, reason) {
      await commands().dispatch(SetPartnerRiskStatus, { id, status: 'blocked', reason })
    },
  }
}

/**
 * Faturası ya da cari hareketi olan cari silinemez (geçmiş belgeler kimliğini korur); açık
 * (kapatılmamış) faturası olan cari birleştirilemez.
 */
export function registerPartnerChecks(extensions: ExtensionRegistry, t: FinanceTables): void {
  extensions.decide(PartnerDeleteCheck, async ({ partnerId }) => {
    const used =
      (await t.invoices.count({ partner_id: partnerId })) +
      (await t.ledger.count({ partner_id: partnerId })) +
      (await t.payments.count({ partner_id: partnerId })) +
      (await t.collectionNotes.count({ partner_id: partnerId })) +
      (await t.plannedPayments.count({ partner_id: partnerId })) +
      (await t.instrumentSlips.count({ partner_id: partnerId }))
    return used > 0
      ? deny(__('Carinin faturaları, tahsilat/ödeme kayıtları, çek/senet bordroları, tahsilat görüşmeleri, düzenli ödemeleri veya cari hareketleri var; silmek yerine pasife alın.'))
      : allow
  })
  extensions.decide(PartnerMergeCheck, async ({ partnerId }) => {
    const open = (await t.invoices.find({ partner_id: partnerId })).filter(
      (i) => i.status === 'draft' || i.status === 'pending_approval'
    )
    const payments = await t.payments.count({ partner_id: partnerId, status: 'draft' })
    if (payments)
      return deny(__('Birleşecek carinin taslak tahsilat/ödeme kaydı var ({payments}). Önce kesinleştirin veya silin.', { payments }))
    const slips = await t.instrumentSlips.count({ partner_id: partnerId, status: 'draft' })
    if (slips)
      return deny(__('Birleşecek carinin taslak çek/senet bordrosu var ({slips}). Önce kesinleştirin veya silin.', { slips }))
    return open.length
      ? deny(__('Birleşecek carinin taslak faturaları var ({count}). Önce kesinleştirin veya silin.', { count: open.length }))
      : allow
  })
}
