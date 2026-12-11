import ContactSetting from '../models/contact_setting.ts'
import Contact from '../models/contact.ts'
import ContactRole from '../models/contact_role.ts'
import ContactAddress from '../models/contact_address.ts'
import ContactBankAccount from '../models/contact_bank_account.ts'
import ContactRelationship from '../models/contact_relationship.ts'
import ContactSegment from '../models/contact_segment.ts'
import ContactPaymentTerm from '../models/contact_payment_term.ts'
import ContactCompanyView from '../models/contact_company_view.ts'
import ContactDocument from '../models/contact_document.ts'
import ContactActivity from '../models/contact_activity.ts'
import {
  CONTACT_SETTINGS_KEYS,
  isContactType,
  type ContactRoleCode,
  type PartnerCategory,
  type PartnerLifecycleStatus,
  type RiskLevel,
} from '../constants.ts'
import { BusinessPartnerQualityEngine } from '../domain/business_partner_quality_engine.ts'
import { TaxAndIbanValidator } from '../domain/tax_and_iban_validator.ts'

export interface ContactModuleSettings {
  bpCodePrefix: string
  autoGenerateBpCode: boolean
  defaultPartnerCategory: PartnerCategory
  defaultCurrency: string
  requireTaxIdForCompany: boolean
  validateTaxCheckDigit: boolean
  validateIbanCheckDigit: boolean
  defaultCreditLimit: number
  autoHoldOnCreditExceed: boolean
  requireApprovalForActivation: boolean
  duplicateCheckOnCreate: boolean
  minQualityScoreForActive: number
  kycExpiryWarningDays: number
  availableTags: string
}

const DEFAULT_SETTINGS: ContactModuleSettings = {
  bpCodePrefix: 'BP',
  autoGenerateBpCode: true,
  defaultPartnerCategory: 'organization',
  defaultCurrency: 'TRY',
  requireTaxIdForCompany: false,
  validateTaxCheckDigit: false,
  validateIbanCheckDigit: true,
  defaultCreditLimit: 0,
  autoHoldOnCreditExceed: false,
  requireApprovalForActivation: false,
  duplicateCheckOnCreate: true,
  minQualityScoreForActive: 40,
  kycExpiryWarningDays: 30,
  availableTags: 'VIP, Bayi, Stratejik Ortak, Kurumsal, Kamu, İhracat',
}

class ContactBpService {
  async getSettings(): Promise<ContactModuleSettings> {
    const keys = Object.values(CONTACT_SETTINGS_KEYS)
    const rows = await ContactSetting.query().whereIn('key', keys)
    const map = new Map<string, string | null>(rows.map((r) => [r.key, r.value]))
    const getBool = (k: string, fallback: boolean) => {
      const v = map.get(k)
      if (v === undefined || v === null) return fallback
      return v === 'true' || v === '1'
    }
    const getNum = (k: string, fallback: number) => {
      const v = map.get(k)
      const n = Number(v)
      return v !== undefined && v !== null && !Number.isNaN(n) ? n : fallback
    }
    const getStr = (k: string, fallback: string) => {
      const v = map.get(k)
      return v && v.trim() ? v.trim() : fallback
    }

    const cat = getStr(
      CONTACT_SETTINGS_KEYS.defaultPartnerCategory,
      DEFAULT_SETTINGS.defaultPartnerCategory
    )
    return {
      bpCodePrefix: getStr(CONTACT_SETTINGS_KEYS.bpCodePrefix, DEFAULT_SETTINGS.bpCodePrefix),
      autoGenerateBpCode: getBool(
        CONTACT_SETTINGS_KEYS.autoGenerateBpCode,
        DEFAULT_SETTINGS.autoGenerateBpCode
      ),
      defaultPartnerCategory: cat === 'person' || cat === 'group' ? cat : 'organization',
      defaultCurrency: getStr(
        CONTACT_SETTINGS_KEYS.defaultCurrency,
        DEFAULT_SETTINGS.defaultCurrency
      ),
      requireTaxIdForCompany: getBool(
        CONTACT_SETTINGS_KEYS.requireTaxIdForCompany,
        DEFAULT_SETTINGS.requireTaxIdForCompany
      ),
      validateTaxCheckDigit: getBool(
        CONTACT_SETTINGS_KEYS.validateTaxCheckDigit,
        DEFAULT_SETTINGS.validateTaxCheckDigit
      ),
      validateIbanCheckDigit: getBool(
        CONTACT_SETTINGS_KEYS.validateIbanCheckDigit,
        DEFAULT_SETTINGS.validateIbanCheckDigit
      ),
      defaultCreditLimit: getNum(
        CONTACT_SETTINGS_KEYS.defaultCreditLimit,
        DEFAULT_SETTINGS.defaultCreditLimit
      ),
      autoHoldOnCreditExceed: getBool(
        CONTACT_SETTINGS_KEYS.autoHoldOnCreditExceed,
        DEFAULT_SETTINGS.autoHoldOnCreditExceed
      ),
      requireApprovalForActivation: getBool(
        CONTACT_SETTINGS_KEYS.requireApprovalForActivation,
        DEFAULT_SETTINGS.requireApprovalForActivation
      ),
      duplicateCheckOnCreate: getBool(
        CONTACT_SETTINGS_KEYS.duplicateCheckOnCreate,
        DEFAULT_SETTINGS.duplicateCheckOnCreate
      ),
      minQualityScoreForActive: getNum(
        CONTACT_SETTINGS_KEYS.minQualityScoreForActive,
        DEFAULT_SETTINGS.minQualityScoreForActive
      ),
      kycExpiryWarningDays: getNum(
        CONTACT_SETTINGS_KEYS.kycExpiryWarningDays,
        DEFAULT_SETTINGS.kycExpiryWarningDays
      ),
      availableTags: getStr(CONTACT_SETTINGS_KEYS.availableTags, DEFAULT_SETTINGS.availableTags),
    }
  }

  async saveSettings(
    payload: Partial<Record<keyof ContactModuleSettings, unknown>>
  ): Promise<void> {
    const entries = Object.entries(CONTACT_SETTINGS_KEYS) as Array<
      [keyof ContactModuleSettings, string]
    >
    for (const [prop, dbKey] of entries) {
      if (payload[prop] === undefined) continue
      const raw = payload[prop]
      const strVal = typeof raw === 'boolean' ? (raw ? 'true' : 'false') : String(raw ?? '').trim()
      const existing = await ContactSetting.query().where('key', dbKey).first()
      if (existing) {
        existing.value = strVal
        await existing.save()
      } else {
        await ContactSetting.create({
          key: dbKey,
          value: strVal,
        })
      }
    }
  }

  /**
   * Ensures baseline enterprise Payment Terms & Partner Segments exist on first visit.
   */
  async ensureBaselineMasterData(): Promise<void> {
    const ptCount = await ContactPaymentTerm.query().count('* as total').first()
    if (Number(ptCount?.$extras.total || 0) === 0) {
      await ContactPaymentTerm.createMany([
        {
          code: 'CASH',
          name: 'Peşin Ödeme',
          days: 0,
          earlyDiscountPercent: 0,
          earlyDiscountDays: 0,
          isDefault: false,
          isActive: true,
          description: 'Fatura tarihinde peşin tahsilat/ödeme',
        },
        {
          code: 'NET15',
          name: 'Net 15 Gün',
          days: 15,
          earlyDiscountPercent: 0,
          earlyDiscountDays: 0,
          isDefault: false,
          isActive: true,
          description: 'Fatura tarihinden itibaren 15 gün vade',
        },
        {
          code: 'NET30',
          name: 'Net 30 Gün',
          days: 30,
          earlyDiscountPercent: 2,
          earlyDiscountDays: 7,
          isDefault: true,
          isActive: true,
          description: 'Standart 30 gün ticari vade (7 günde %2 erken ödeme iskontosu)',
        },
        {
          code: 'NET60',
          name: 'Net 60 Gün',
          days: 60,
          earlyDiscountPercent: 0,
          earlyDiscountDays: 0,
          isDefault: false,
          isActive: true,
          description: 'Kurumsal 60 gün vade',
        },
        {
          code: 'NET90',
          name: 'Net 90 Gün',
          days: 90,
          earlyDiscountPercent: 0,
          earlyDiscountDays: 0,
          isDefault: false,
          isActive: true,
          description: 'Uzun vadeli sözleşmeli ödeme',
        },
      ])
    }

    const segCount = await ContactSegment.query().count('* as total').first()
    if (Number(segCount?.$extras.total || 0) === 0) {
      const net30 = await ContactPaymentTerm.query().where('code', 'NET30').first()
      const net60 = await ContactPaymentTerm.query().where('code', 'NET60').first()
      await ContactSegment.createMany([
        {
          code: 'VIP-CUST',
          name: 'VIP Kurumsal Müşteri',
          partnerScope: 'customer',
          defaultPaymentTermId: net60?.id || null,
          defaultCreditLimit: 500000,
          color: '#0f6cbd',
          description: 'Öncelikli büyük ölçekli kurumsal müşteriler',
          isActive: true,
        },
        {
          code: 'DEALER',
          name: 'Yetkili Bayi & Distribütör',
          partnerScope: 'customer',
          defaultPaymentTermId: net30?.id || null,
          defaultCreditLimit: 250000,
          color: '#4f52b2',
          description: 'Bölgesel bayi ve satış kanalı iş ortakları',
          isActive: true,
        },
        {
          code: 'STRAT-SUP',
          name: 'Stratejik Tedarikçi',
          partnerScope: 'supplier',
          defaultPaymentTermId: net30?.id || null,
          defaultCreditLimit: 0,
          color: '#107c10',
          description: 'Onaylı birincil hammadde ve hizmet tedarikçileri',
          isActive: true,
        },
        {
          code: 'SME',
          name: 'Standart KOBİ Cari',
          partnerScope: 'all',
          defaultPaymentTermId: net30?.id || null,
          defaultCreditLimit: 50000,
          color: '#ca5010',
          description: 'Genel KOBİ müşteri ve tedarikçiler',
          isActive: true,
        },
      ])
    }
  }

  async generateNextBpCode(): Promise<string> {
    const settings = await this.getSettings()
    const prefix = (settings.bpCodePrefix || 'BP').toUpperCase()
    const latest = await Contact.query().orderBy('id', 'desc').first()
    const nextNum = (latest?.id || 0) + 101
    return `${prefix}-${String(nextNum).padStart(6, '0')}`
  }

  async syncLegacyRoles(contact: Contact): Promise<void> {
    const existingRoles = await ContactRole.query().where('contact_id', contact.id)
    const activeCodes = new Set(existingRoles.filter((r) => r.isActive).map((r) => r.roleCode))

    if (contact.isCustomer && !activeCodes.has('customer')) {
      await ContactRole.updateOrCreate(
        { contactId: contact.id, roleCode: 'customer' },
        { isActive: true }
      )
    }
    if (contact.isSupplier && !activeCodes.has('supplier')) {
      await ContactRole.updateOrCreate(
        { contactId: contact.id, roleCode: 'supplier' },
        { isActive: true }
      )
    }
  }

  async syncRoleFlagsFromRoles(contactId: number): Promise<void> {
    const roles = await ContactRole.query().where('contact_id', contactId).where('is_active', true)
    const codes = new Set(roles.map((r) => r.roleCode))
    const contact = await Contact.find(contactId)
    if (!contact) return
    contact.isCustomer = codes.has('customer') || codes.has('dealer')
    contact.isSupplier = codes.has('supplier') || codes.has('carrier')
    await contact.save()
  }

  async recalculateQuality(contactId: number) {
    const contact = await Contact.find(contactId)
    if (!contact) return null

    const [addrCnt, bankCnt, docCnt, relCnt] = await Promise.all([
      ContactAddress.query().where('contact_id', contactId).count('* as total').first(),
      ContactBankAccount.query().where('contact_id', contactId).count('* as total').first(),
      ContactDocument.query()
        .where('contact_id', contactId)
        .where('verification_status', 'verified')
        .count('* as total')
        .first(),
      ContactRelationship.query().where('source_contact_id', contactId).count('* as total').first(),
    ])

    const result = BusinessPartnerQualityEngine.evaluate({
      name: contact.name,
      legalName: contact.legalName,
      taxId: contact.taxId,
      taxOffice: contact.taxOffice,
      email: contact.email,
      phone: contact.phone,
      city: contact.city,
      address: contact.address,
      paymentTermId: contact.paymentTermId,
      segmentId: contact.segmentId,
      type: contact.type,
      addressesCount: Number(addrCnt?.$extras.total || 0),
      bankAccountsCount: Number(bankCnt?.$extras.total || 0),
      verifiedDocumentsCount: Number(docCnt?.$extras.total || 0),
      relationshipsCount: Number(relCnt?.$extras.total || 0),
    })

    contact.dataQualityScore = result.score
    contact.dataQualityGrade = result.grade
    await contact.save()
    return result
  }

  async logActivity(
    contactId: number,
    activityType: string,
    subject: string,
    description?: string | null,
    userId?: number | null,
    metadata?: Record<string, unknown>
  ) {
    return ContactActivity.create({
      contactId,
      activityType,
      subject,
      description: description || null,
      userId: userId || null,
      metadataJson: metadata ? JSON.stringify(metadata) : null,
    })
  }

  async createBusinessPartner(
    input: Record<string, unknown>,
    userId?: number | null,
    companyId?: number | null
  ): Promise<{ contact: Contact; warning?: string }> {
    const settings = await this.getSettings()
    const name = String(input.name || '').trim()
    if (!name) throw new Error('Lütfen geçerli bir kişi veya firma adı girin.')

    const rawType = isContactType(input.type) ? input.type : 'company'
    const taxId = String(input.tax_id || '').trim() || null
    if (taxId && settings.validateTaxCheckDigit) {
      const check = TaxAndIbanValidator.validateTaxId(taxId, true)
      if (!check.valid) throw new Error(check.message || 'Vergi / TC Kimlik numarası geçersiz.')
    }

    const bpCode =
      String(input.bp_code || '').trim() ||
      (settings.autoGenerateBpCode ? await this.generateNextBpCode() : null)

    const isCustomer =
      input.is_customer === 'on' || input.is_customer === '1' || input.is_customer === true
    const isSupplier =
      input.is_supplier === 'on' || input.is_supplier === '1' || input.is_supplier === true

    const initialLifecycle: PartnerLifecycleStatus = settings.requireApprovalForActivation
      ? 'pending_approval'
      : 'active'

    const partnerCategory: PartnerCategory =
      input.partner_category === 'person' || input.partner_category === 'group'
        ? input.partner_category
        : rawType === 'individual'
          ? 'person'
          : 'organization'

    const contact = await Contact.create({
      bpCode,
      name,
      legalName: String(input.legal_name || '').trim() || (rawType === 'company' ? name : null),
      tradeName: String(input.trade_name || '').trim() || null,
      company: String(input.company || '').trim() || null,
      type: rawType,
      partnerCategory,
      parentId: input.parent_id ? Number(input.parent_id) : null,
      jobTitle: String(input.job_title || '').trim() || null,
      department: String(input.department || '').trim() || null,
      email: String(input.email || '').trim() || null,
      phone: String(input.phone || '').trim() || null,
      mobile: String(input.mobile || '').trim() || null,
      city: String(input.city || '').trim() || null,
      address: String(input.address || '').trim() || null,
      website: String(input.website || '').trim() || null,
      taxOffice: String(input.tax_office || '').trim() || null,
      taxId,
      mersisNo: String(input.mersis_no || '').trim() || null,
      tradeRegistryNo: String(input.trade_registry_no || '').trim() || null,
      kepAddress: String(input.kep_address || '').trim() || null,
      eInvoiceRegistered:
        input.e_invoice_registered === 'on' ||
        input.e_invoice_registered === '1' ||
        input.e_invoice_registered === true,
      eInvoiceAlias: String(input.e_invoice_alias || '').trim() || null,
      eDispatchRegistered:
        input.e_dispatch_registered === 'on' ||
        input.e_dispatch_registered === '1' ||
        input.e_dispatch_registered === true,
      industry: String(input.industry || '').trim() || null,
      segmentId: input.segment_id ? Number(input.segment_id) : null,
      paymentTermId: input.payment_term_id ? Number(input.payment_term_id) : null,
      currencyCode: String(input.currency_code || settings.defaultCurrency || 'TRY').toUpperCase(),
      language: String(input.language || 'tr'),
      ownerUserId: input.owner_user_id ? Number(input.owner_user_id) : userId || null,
      tags: String(input.tags || '').trim() || null,
      notes: String(input.notes || '').trim() || null,
      useCreditLimit:
        input.use_credit_limit === 'on' ||
        input.use_credit_limit === '1' ||
        input.use_credit_limit === true ||
        Number(input.credit_limit || settings.defaultCreditLimit) > 0,
      creditLimit: Number(input.credit_limit || settings.defaultCreditLimit || 0),
      isCustomer: isCustomer || (!isCustomer && !isSupplier),
      isSupplier,
      lifecycleStatus: initialLifecycle,
      riskLevel: (input.risk_level as RiskLevel) || 'low',
      riskScore: 15,
      companyId: companyId || null,
      createdBy: userId || null,
      updatedBy: userId || null,
    })

    await this.syncLegacyRoles(contact)

    // Auto-create headquarters address if city/address provided
    if (contact.address || contact.city) {
      await ContactAddress.create({
        contactId: contact.id,
        label: 'Genel Merkez',
        addressType: 'headquarters',
        isPrimary: true,
        country: 'Türkiye',
        city: contact.city,
        addressLine1: contact.address || contact.city || 'Belirtilmedi',
        phone: contact.phone,
        email: contact.email,
      })
    }

    await this.recalculateQuality(contact.id)
    await this.logActivity(
      contact.id,
      'note',
      'İş Ortağı Kartı Oluşturuldu',
      `${contact.bpCode || ''} · ${contact.name} sisteme kaydedildi.`,
      userId
    )

    return { contact }
  }

  async updateBusinessPartner(
    contact: Contact,
    input: Record<string, unknown>,
    userId?: number | null
  ): Promise<Contact> {
    const settings = await this.getSettings()
    const name = String(input.name || '').trim()
    if (!name) throw new Error('İş ortağı adı boş bırakılamaz.')

    const taxId = String(input.tax_id || '').trim() || null
    if (taxId && settings.validateTaxCheckDigit) {
      const check = TaxAndIbanValidator.validateTaxId(taxId, true)
      if (!check.valid) throw new Error(check.message || 'Vergi / TC Kimlik numarası geçersiz.')
    }

    const rawType = isContactType(input.type) ? input.type : contact.type
    const isCustomer =
      input.is_customer === 'on' || input.is_customer === '1' || input.is_customer === true
    const isSupplier =
      input.is_supplier === 'on' || input.is_supplier === '1' || input.is_supplier === true

    const prevCredit = Number(contact.creditLimit || 0)
    const nextCredit =
      input.credit_limit !== undefined ? Number(input.credit_limit || 0) : prevCredit

    contact.merge({
      bpCode:
        String(input.bp_code || '').trim() || contact.bpCode || (await this.generateNextBpCode()),
      name,
      legalName: String(input.legal_name || '').trim() || null,
      tradeName: String(input.trade_name || '').trim() || null,
      company: String(input.company || '').trim() || null,
      type: rawType,
      partnerCategory:
        input.partner_category === 'person' ||
        input.partner_category === 'group' ||
        input.partner_category === 'organization'
          ? input.partner_category
          : contact.partnerCategory,
      parentId: input.parent_id ? Number(input.parent_id) : null,
      jobTitle: String(input.job_title || '').trim() || null,
      department: String(input.department || '').trim() || null,
      email: String(input.email || '').trim() || null,
      phone: String(input.phone || '').trim() || null,
      mobile: String(input.mobile || '').trim() || null,
      city: String(input.city || '').trim() || null,
      address: String(input.address || '').trim() || null,
      website: String(input.website || '').trim() || null,
      taxOffice: String(input.tax_office || '').trim() || null,
      taxId,
      mersisNo: String(input.mersis_no || '').trim() || null,
      tradeRegistryNo: String(input.trade_registry_no || '').trim() || null,
      kepAddress: String(input.kep_address || '').trim() || null,
      eInvoiceRegistered:
        input.e_invoice_registered === 'on' ||
        input.e_invoice_registered === '1' ||
        input.e_invoice_registered === true,
      eInvoiceAlias: String(input.e_invoice_alias || '').trim() || null,
      eDispatchRegistered:
        input.e_dispatch_registered === 'on' ||
        input.e_dispatch_registered === '1' ||
        input.e_dispatch_registered === true,
      industry: String(input.industry || '').trim() || null,
      segmentId: input.segment_id ? Number(input.segment_id) : null,
      paymentTermId: input.payment_term_id ? Number(input.payment_term_id) : null,
      currencyCode: String(input.currency_code || contact.currencyCode || 'TRY').toUpperCase(),
      language: String(input.language || contact.language || 'tr'),
      tags: String(input.tags || '').trim() || null,
      notes: String(input.notes || '').trim() || null,
      useCreditLimit:
        input.use_credit_limit !== undefined
          ? input.use_credit_limit === 'on' ||
            input.use_credit_limit === '1' ||
            input.use_credit_limit === true
          : contact.useCreditLimit,
      creditLimit: nextCredit,
      riskLevel:
        input.risk_level === 'low' ||
        input.risk_level === 'medium' ||
        input.risk_level === 'high' ||
        input.risk_level === 'critical'
          ? input.risk_level
          : contact.riskLevel,
      isCustomer,
      isSupplier,
      updatedBy: userId || null,
    })

    await contact.save()
    await this.syncLegacyRoles(contact)
    await this.recalculateQuality(contact.id)

    if (prevCredit !== nextCredit) {
      await this.logActivity(
        contact.id,
        'credit_change',
        'Kredi Limiti Güncellendi',
        `Kredi limiti ₺${prevCredit.toLocaleString('tr-TR')} → ₺${nextCredit.toLocaleString('tr-TR')} olarak değiştirildi.`,
        userId
      )
    }

    return contact
  }

  async addRole(contactId: number, roleCode: ContactRoleCode, notes?: string | null) {
    await ContactRole.updateOrCreate(
      { contactId, roleCode },
      { isActive: true, notes: notes || null }
    )
    await this.syncRoleFlagsFromRoles(contactId)
  }

  async removeRole(contactId: number, roleId: number) {
    const role = await ContactRole.query()
      .where('id', roleId)
      .where('contact_id', contactId)
      .first()
    if (role) {
      await role.delete()
      await this.syncRoleFlagsFromRoles(contactId)
    }
  }

  async addAddress(contactId: number, data: Partial<ContactAddress>) {
    if (data.isPrimary) {
      await ContactAddress.query().where('contact_id', contactId).update({ is_primary: false })
    }
    const addr = await ContactAddress.create({
      contactId,
      label: data.label || 'Adres',
      addressType: data.addressType || 'headquarters',
      isPrimary: Boolean(data.isPrimary),
      country: data.country || 'Türkiye',
      city: data.city || null,
      district: data.district || null,
      postalCode: data.postalCode || null,
      addressLine1: data.addressLine1 || '',
      addressLine2: data.addressLine2 || null,
      phone: data.phone || null,
      email: data.email || null,
      deliveryNotes: data.deliveryNotes || null,
    })
    if (addr.isPrimary) {
      const contact = await Contact.find(contactId)
      if (contact) {
        contact.city = addr.city || contact.city
        contact.address = addr.addressLine1
        await contact.save()
      }
    }
    await this.recalculateQuality(contactId)
    return addr
  }

  async addBankAccount(contactId: number, data: Partial<ContactBankAccount>) {
    const settings = await this.getSettings()
    const check = TaxAndIbanValidator.validateIban(data.iban, settings.validateIbanCheckDigit)
    if (!check.valid) {
      throw new Error(check.message || 'Geçersiz IBAN numarası.')
    }
    if (data.isDefault) {
      await ContactBankAccount.query().where('contact_id', contactId).update({ is_default: false })
    }
    const acc = await ContactBankAccount.create({
      contactId,
      bankName: data.bankName || '',
      branchName: data.branchName || null,
      branchCode: data.branchCode || null,
      accountHolder: data.accountHolder || null,
      iban: check.formatted,
      swiftBic: data.swiftBic ? data.swiftBic.toUpperCase() : null,
      currencyCode: (data.currencyCode || 'TRY').toUpperCase(),
      isDefault: Boolean(data.isDefault),
      isVerified: Boolean(data.isVerified),
      notes: data.notes || null,
    })
    await this.recalculateQuality(contactId)
    return acc
  }

  async addCompanyView(contactId: number, data: Partial<ContactCompanyView>) {
    return ContactCompanyView.updateOrCreate(
      { contactId, companyId: Number(data.companyId) },
      {
        arAccountCode: data.arAccountCode || null,
        apAccountCode: data.apAccountCode || null,
        paymentTermOverrideId: data.paymentTermOverrideId || null,
        creditLimitOverride:
          data.creditLimitOverride !== undefined && data.creditLimitOverride !== null
            ? Number(data.creditLimitOverride)
            : null,
        isBlocked: Boolean(data.isBlocked),
        blockReason: data.blockReason || null,
      }
    )
  }

  async addDocument(contactId: number, data: Partial<ContactDocument>, userId?: number | null) {
    const doc = await ContactDocument.create({
      contactId,
      documentType: data.documentType || 'other',
      title: data.title || 'Belge',
      documentNumber: data.documentNumber || null,
      fileUrl: data.fileUrl || null,
      issueDate: data.issueDate || null,
      expiryDate: data.expiryDate || null,
      verificationStatus: data.verificationStatus || 'pending',
      uploadedBy: userId || null,
      notes: data.notes || null,
    })
    await this.recalculateQuality(contactId)
    await this.logActivity(
      contactId,
      'document',
      `KYC Belgesi Eklendi: ${doc.title}`,
      doc.documentNumber,
      userId
    )
    return doc
  }
}

export const contactBpService = new ContactBpService()
export default contactBpService
