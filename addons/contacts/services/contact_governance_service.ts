import db from '@adonisjs/lucid/services/db'
import Contact from '../models/contact.ts'
import ContactRole from '../models/contact_role.ts'
import ContactAddress from '../models/contact_address.ts'
import ContactBankAccount from '../models/contact_bank_account.ts'
import ContactRelationship from '../models/contact_relationship.ts'
import ContactDocument from '../models/contact_document.ts'
import ContactActivity from '../models/contact_activity.ts'
import {
  PARTNER_LIFECYCLE_DEFINITIONS,
  type LedgerDocumentType,
  type PartnerLifecycleStatus,
} from '../constants.ts'
import { PartnerLifecycleEngine } from '../domain/partner_lifecycle_engine.ts'
import { DeduplicationEngine } from '../domain/deduplication_engine.ts'
import contactBpService from './contact_bp_service.ts'

class ContactGovernanceService {
  /**
   * Transitions a Business Partner through the SAP/Dynamics lifecycle state machine.
   */
  async transitionLifecycle(
    contactId: number,
    targetStatus: PartnerLifecycleStatus,
    reason: string | null,
    userId?: number | null
  ): Promise<Contact> {
    const contact = await Contact.findOrFail(contactId)
    const current = (contact.lifecycleStatus || 'active') as PartnerLifecycleStatus

    if (!PartnerLifecycleEngine.canTransition(current, targetStatus)) {
      throw new Error(`"${current}" durumundan "${targetStatus}" durumuna geçiş yapılamaz.`)
    }

    if (PartnerLifecycleEngine.requiresReason(targetStatus) && (!reason || !reason.trim())) {
      throw new Error('Kredi blokesi veya bloke işlemi için gerekçe girilmelidir.')
    }

    contact.lifecycleStatus = targetStatus
    contact.holdReason =
      targetStatus === 'on_hold' || targetStatus === 'blocked' ? reason?.trim() || null : null
    contact.updatedBy = userId || null
    await contact.save()

    const fromLabel = PARTNER_LIFECYCLE_DEFINITIONS[current]?.label || current
    const toLabel = PARTNER_LIFECYCLE_DEFINITIONS[targetStatus]?.label || targetStatus
    await contactBpService.logActivity(
      contact.id,
      'lifecycle_change',
      `Yaşam Döngüsü: ${fromLabel} → ${toLabel}`,
      reason?.trim() || null,
      userId
    )

    return contact
  }

  /**
   * Scans all non-archived Business Partners for duplicate candidates.
   */
  async scanDuplicates() {
    const all = await Contact.query().orderBy('id', 'asc')
    return DeduplicationEngine.findDuplicates(
      all.map((c) => ({
        id: c.id,
        bpCode: c.bpCode,
        name: c.name,
        taxId: c.taxId,
        email: c.email,
        phone: c.phone,
        city: c.city,
        lifecycleStatus: c.lifecycleStatus || 'active',
      }))
    )
  }

  /**
   * Atomically merges a duplicate Business Partner into a master record.
   * Re-parents sub-resources (addresses, bank accounts, roles, documents, activities, child contacts)
   * and archives the duplicate with full audit traceability.
   */
  async mergePartners(masterId: number, duplicateId: number, userId?: number | null) {
    if (masterId === duplicateId) {
      throw new Error('Aynı kayıt kendisiyle birleştirilemez.')
    }

    const master = await Contact.findOrFail(masterId)
    const duplicate = await Contact.findOrFail(duplicateId)

    await db.transaction(async (trx) => {
      // Fill blank core fields on master from duplicate
      if (!master.taxId && duplicate.taxId) master.taxId = duplicate.taxId
      if (!master.taxOffice && duplicate.taxOffice) master.taxOffice = duplicate.taxOffice
      if (!master.email && duplicate.email) master.email = duplicate.email
      if (!master.phone && duplicate.phone) master.phone = duplicate.phone
      if (!master.website && duplicate.website) master.website = duplicate.website
      if (!master.mersisNo && duplicate.mersisNo) master.mersisNo = duplicate.mersisNo
      if (duplicate.isCustomer) master.isCustomer = true
      if (duplicate.isSupplier) master.isSupplier = true
      master.useTransaction(trx)
      await master.save()

      // Move sub-resources
      await ContactAddress.query({ client: trx })
        .where('contact_id', duplicate.id)
        .update({ contact_id: master.id, is_primary: false })
      await ContactBankAccount.query({ client: trx })
        .where('contact_id', duplicate.id)
        .update({ contact_id: master.id, is_default: false })
      await ContactDocument.query({ client: trx })
        .where('contact_id', duplicate.id)
        .update({ contact_id: master.id })
      await ContactActivity.query({ client: trx })
        .where('contact_id', duplicate.id)
        .update({ contact_id: master.id })
      await ContactRelationship.query({ client: trx })
        .where('source_contact_id', duplicate.id)
        .whereNot('target_contact_id', master.id)
        .update({ source_contact_id: master.id })
      await Contact.query({ client: trx })
        .where('parent_id', duplicate.id)
        .update({ parent_id: master.id })

      // Merge unique BP roles
      const dupRoles = await ContactRole.query({ client: trx }).where('contact_id', duplicate.id)
      const masterRoles = await ContactRole.query({ client: trx }).where('contact_id', master.id)
      const masterRoleSet = new Set(masterRoles.map((r) => r.roleCode))
      for (const r of dupRoles) {
        if (!masterRoleSet.has(r.roleCode)) {
          await ContactRole.create(
            { contactId: master.id, roleCode: r.roleCode, isActive: r.isActive },
            { client: trx }
          )
        }
      }

      // Archive duplicate
      duplicate.useTransaction(trx)
      duplicate.lifecycleStatus = 'archived'
      duplicate.holdReason = `Birleştirildi → #${master.id} (${master.name})`
      await duplicate.save()
    })

    await contactBpService.recalculateQuality(master.id)
    await contactBpService.logActivity(
      master.id,
      'merge',
      `Mükerrer Kayıt Birleştirildi: ${duplicate.name}`,
      `#${duplicate.id} (${duplicate.bpCode || '—'}) kaydının adres, banka, belge ve aktiviteleri bu ana karta aktarıldı.`,
      userId
    )

    return { master, duplicate }
  }

  /**
   * Computes Partner Ledger (Cari Hesap Ekstresi) dynamically from Invoicing module.
   */
  async getLedgerData(contactId: number) {
    try {
      const { default: Invoice } = await import('../../invoicing/models/invoice.ts')
      const { default: InvoicePayment } = await import('../../invoicing/models/invoice_payment.ts')

      const invoices = await Invoice.query()
        .where('contact_id', contactId)
        .where('status', '!=', 'cancelled')
        .orderBy('invoice_date', 'asc')
        .orderBy('id', 'asc')

      const invoiceIds = invoices.map((inv) => inv.id)
      const payments =
        invoiceIds.length > 0
          ? await InvoicePayment.query()
              .whereIn('invoice_id', invoiceIds)
              .orderBy('payment_date', 'asc')
              .orderBy('id', 'asc')
          : []

      interface LedgerEntry {
        date: string
        documentType: LedgerDocumentType
        ref: string
        description: string
        debit: number
        credit: number
        balance: number
        rawDate: string
      }

      const rawEntries: LedgerEntry[] = []

      for (const inv of invoices) {
        const isCustomer = inv.type === 'out_invoice'
        const amount = Number(inv.totalAmount) || 0
        rawEntries.push({
          date: inv.invoiceDate,
          rawDate: inv.invoiceDate,
          documentType: isCustomer ? 'invoice' : 'bill',
          ref: inv.ref,
          description: isCustomer
            ? `Müşteri Satış Faturası (${inv.sourceDocument || 'Doğrudan'})`
            : `Tedarikçi Alış Faturası (${inv.sourceDocument || 'Doğrudan'})`,
          debit: isCustomer ? amount : 0,
          credit: isCustomer ? 0 : amount,
          balance: 0,
        })
      }

      const invMap = new Map(invoices.map((i) => [i.id, i]))
      for (const pay of payments) {
        const parentInv = invMap.get(pay.invoiceId)
        const isCustomer = parentInv ? parentInv.type === 'out_invoice' : true
        const amount = Number(pay.amount) || 0
        rawEntries.push({
          date: pay.paymentDate,
          rawDate: pay.paymentDate,
          documentType: 'payment',
          ref: pay.reference || `PAY-${pay.id}`,
          description: isCustomer
            ? `Tahsilat Alındı (${parentInv?.ref || ''} - ${pay.paymentMethod})`
            : `Tedarikçiye Ödeme Yapıldı (${parentInv?.ref || ''} - ${pay.paymentMethod})`,
          debit: isCustomer ? 0 : amount,
          credit: isCustomer ? amount : 0,
          balance: 0,
        })
      }

      rawEntries.sort((a, b) => a.rawDate.localeCompare(b.rawDate))

      let runningBalance = 0
      let totalDebit = 0
      let totalCredit = 0

      const ledgerItems = rawEntries.map((item) => {
        totalDebit += item.debit
        totalCredit += item.credit
        runningBalance = runningBalance + item.debit - item.credit
        return { ...item, balance: runningBalance }
      })

      const openInvoicesCount = invoices.filter((i) => i.paymentState !== 'paid').length

      return {
        ledgerItems,
        totalDebit,
        totalCredit,
        balance: runningBalance,
        openInvoicesCount,
      }
    } catch {
      return {
        ledgerItems: [],
        totalDebit: 0,
        totalCredit: 0,
        balance: 0,
        openInvoicesCount: 0,
      }
    }
  }
}

export const contactGovernanceService = new ContactGovernanceService()
export default contactGovernanceService
