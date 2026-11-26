import Partner from '../../base/models/partner.ts'
import Contact from '../models/contact.ts'

export interface ContactMigrationSummary {
  total: number
  created: number
  updated: number
}

/**
 * Unification bridge between legacy `contacts` records and the enterprise `partners` master table.
 * Idempotently syncs contact records into `partners` without disrupting existing foreign keys.
 */
class PartnerSyncService {
  async syncContactToPartner(contact: Contact): Promise<{ partner: Partner; created: boolean }> {
    let existing: Partner | null = null

    if (contact.taxId) {
      existing = await Partner.query().where('vat', contact.taxId).first()
    }
    if (!existing && contact.email) {
      existing = await Partner.query().where('email', contact.email).first()
    }
    if (!existing) {
      existing = await Partner.query().where('name', contact.name).first()
    }

    const attributes = {
      name: contact.company ? `${contact.name} (${contact.company})` : contact.name,
      isCompany: contact.type === 'company',
      type: 'contact' as const,
      email: contact.email,
      phone: contact.phone,
      website: contact.website,
      vat: contact.taxId,
      isCustomer: Boolean(contact.isCustomer),
      isSupplier: Boolean(contact.isSupplier),
      useCreditLimit: Boolean(contact.useCreditLimit),
      creditLimit: Number(contact.creditLimit) || 0,
      isActive: true,
    }

    if (existing) {
      existing.merge(attributes)
      await existing.save()
      return { partner: existing, created: false }
    }

    const created = await Partner.create(attributes)
    return { partner: created, created: true }
  }

  async migrateAllContacts(): Promise<ContactMigrationSummary> {
    const contacts = await Contact.query().orderBy('id', 'asc')
    let created = 0
    let updated = 0

    for (const contact of contacts) {
      const result = await this.syncContactToPartner(contact)
      if (result.created) {
        created++
      } else {
        updated++
      }
    }

    return {
      total: contacts.length,
      created,
      updated,
    }
  }
}

export const partnerSyncService = new PartnerSyncService()
export default partnerSyncService
