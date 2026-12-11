/**
 * Atlas ERP — Business Partner & Contacts Enterprise Domain Constants (SSOT)
 * Benchmarked against SAP S/4HANA Business Partner (BP), Microsoft Dynamics 365 GAB & Oracle TCA.
 */

export const CONTACT_TYPE_DEFINITIONS = {
  individual: {
    code: 'individual',
    label: 'Şahıs / Bireysel',
    badgeColor: 'sky',
    icon: 'ti ti-user',
  },
  company: {
    code: 'company',
    label: 'Şirket / Kurumsal',
    badgeColor: 'indigo',
    icon: 'ti ti-building',
  },
} as const

export type ContactType = keyof typeof CONTACT_TYPE_DEFINITIONS
export const CONTACT_TYPE_KEYS = Object.keys(CONTACT_TYPE_DEFINITIONS) as readonly ContactType[]

export function isContactType(val: unknown): val is ContactType {
  return typeof val === 'string' && val in CONTACT_TYPE_DEFINITIONS
}

export function getContactTypeMeta(type: unknown) {
  if (isContactType(type)) {
    return CONTACT_TYPE_DEFINITIONS[type]
  }
  return CONTACT_TYPE_DEFINITIONS.company
}

export const PARTNER_CATEGORY_DEFINITIONS = {
  organization: {
    code: 'organization',
    label: 'Kuruluş / Şirket',
    icon: 'ti ti-building-skyscraper',
  },
  person: { code: 'person', label: 'Gerçek Kişi / Yetkili', icon: 'ti ti-user' },
  group: { code: 'group', label: 'Holding / Şirketler Grubu', icon: 'ti ti-hierarchy-2' },
} as const

export type PartnerCategory = keyof typeof PARTNER_CATEGORY_DEFINITIONS

export const CONTACT_ROLE_DEFINITIONS = {
  customer: {
    code: 'customer',
    label: 'Müşteri',
    badgeColor: 'success',
    icon: 'ti ti-shopping-cart',
  },
  supplier: {
    code: 'supplier',
    label: 'Tedarikçi',
    badgeColor: 'info',
    icon: 'ti ti-truck-delivery',
  },
  prospect: {
    code: 'prospect',
    label: 'Aday (Prospect)',
    badgeColor: 'warning',
    icon: 'ti ti-target-arrow',
  },
  dealer: {
    code: 'dealer',
    label: 'Bayi / Distribütör',
    badgeColor: 'indigo',
    icon: 'ti ti-building-store',
  },
  carrier: { code: 'carrier', label: 'Nakliyeci / Lojistik', badgeColor: 'sky', icon: 'ti ti-tir' },
  bank: {
    code: 'bank',
    label: 'Banka / Finans Kurumu',
    badgeColor: 'neutral',
    icon: 'ti ti-building-bank',
  },
  government: {
    code: 'government',
    label: 'Kamu Kurumu',
    badgeColor: 'neutral',
    icon: 'ti ti-landmark',
  },
  contact_person: {
    code: 'contact_person',
    label: 'Yetkili Kişi',
    badgeColor: 'sky',
    icon: 'ti ti-id-badge-2',
  },
} as const

export type ContactRoleCode = keyof typeof CONTACT_ROLE_DEFINITIONS
export type ContactRole = ContactRoleCode

export const PARTNER_LIFECYCLE_DEFINITIONS = {
  draft: { code: 'draft', label: 'Taslak', variant: 'neutral', icon: 'ti ti-file-pencil', step: 1 },
  pending_approval: {
    code: 'pending_approval',
    label: 'Onay Bekliyor',
    variant: 'warning',
    icon: 'ti ti-clock-check',
    step: 2,
  },
  active: {
    code: 'active',
    label: 'Aktif',
    variant: 'success',
    icon: 'ti ti-circle-check',
    step: 3,
  },
  on_hold: {
    code: 'on_hold',
    label: 'Kredi Blokesi',
    variant: 'warning',
    icon: 'ti ti-hand-stop',
    step: 4,
  },
  blocked: { code: 'blocked', label: 'Bloke', variant: 'danger', icon: 'ti ti-ban', step: 5 },
  archived: {
    code: 'archived',
    label: 'Arşivlendi',
    variant: 'neutral',
    icon: 'ti ti-archive',
    step: 6,
  },
} as const

export type PartnerLifecycleStatus = keyof typeof PARTNER_LIFECYCLE_DEFINITIONS

export const ADDRESS_TYPE_DEFINITIONS = {
  headquarters: { code: 'headquarters', label: 'Genel Merkez', icon: 'ti ti-building' },
  billing: { code: 'billing', label: 'Fatura Adresi', icon: 'ti ti-file-invoice' },
  shipping: { code: 'shipping', label: 'Sevkiyat / Teslimat', icon: 'ti ti-truck' },
  warehouse: { code: 'warehouse', label: 'Depo / Lojistik', icon: 'ti ti-building-warehouse' },
  branch: { code: 'branch', label: 'Şube / Ofis', icon: 'ti ti-map-pin' },
  other: { code: 'other', label: 'Diğer Adres', icon: 'ti ti-location' },
} as const

export type AddressType = keyof typeof ADDRESS_TYPE_DEFINITIONS

export const RELATIONSHIP_TYPE_DEFINITIONS = {
  contact_person: { code: 'contact_person', label: 'Yetkili Kişi', icon: 'ti ti-user-check' },
  parent_subsidiary: {
    code: 'parent_subsidiary',
    label: 'Bağlı Şirket / İştirak',
    icon: 'ti ti-hierarchy',
  },
  dealer_of: { code: 'dealer_of', label: 'Yetkili Bayi', icon: 'ti ti-building-store' },
  guarantor: { code: 'guarantor', label: 'Kefil / Garantör', icon: 'ti ti-shield-check' },
  accountant: { code: 'accountant', label: 'Mali Müşavir / Muhasebe', icon: 'ti ti-calculator' },
  billing_delegate: {
    code: 'billing_delegate',
    label: 'Fatura / Ödeme Sorumlusu',
    icon: 'ti ti-receipt',
  },
} as const

export type RelationshipType = keyof typeof RELATIONSHIP_TYPE_DEFINITIONS

export const DOCUMENT_TYPE_DEFINITIONS = {
  tax_certificate: {
    code: 'tax_certificate',
    label: 'Vergi Levhası',
    icon: 'ti ti-file-certificate',
  },
  signature_circular: {
    code: 'signature_circular',
    label: 'İmza Sirküleri',
    icon: 'ti ti-writing-sign',
  },
  trade_registry: { code: 'trade_registry', label: 'Ticaret Sicil Gazetesi', icon: 'ti ti-news' },
  contract: { code: 'contract', label: 'Çerçeve Sözleşme', icon: 'ti ti-file-text' },
  kvkk_consent: { code: 'kvkk_consent', label: 'KVKK / Gizlilik Onayı', icon: 'ti ti-shield-lock' },
  iso_cert: { code: 'iso_cert', label: 'ISO / Kalite Sertifikası', icon: 'ti ti-award' },
  other: { code: 'other', label: 'Diğer Belge', icon: 'ti ti-paperclip' },
} as const

export type ContactDocumentType = keyof typeof DOCUMENT_TYPE_DEFINITIONS

export const RISK_LEVEL_DEFINITIONS = {
  low: { code: 'low', label: 'Düşük Risk', variant: 'success' },
  medium: { code: 'medium', label: 'Orta Risk', variant: 'warning' },
  high: { code: 'high', label: 'Yüksek Risk', variant: 'danger' },
  critical: { code: 'critical', label: 'Kritik Risk', variant: 'danger' },
} as const

export type RiskLevel = keyof typeof RISK_LEVEL_DEFINITIONS

export const LEDGER_DOCUMENT_TYPES = {
  invoice: { code: 'invoice', label: 'Müşteri Satış Faturası' },
  bill: { code: 'bill', label: 'Tedarikçi Alış Faturası' },
  payment: { code: 'payment', label: 'Ödeme / Tahsilat' },
} as const

export type LedgerDocumentType = keyof typeof LEDGER_DOCUMENT_TYPES

export const CONTACT_SETTINGS_KEYS = {
  bpCodePrefix: 'contacts.bp_code_prefix',
  autoGenerateBpCode: 'contacts.auto_generate_bp_code',
  defaultPartnerCategory: 'contacts.default_partner_category',
  defaultCurrency: 'contacts.default_currency',
  requireTaxIdForCompany: 'contacts.require_tax_id_for_company',
  validateTaxCheckDigit: 'contacts.validate_tax_check_digit',
  validateIbanCheckDigit: 'contacts.validate_iban_check_digit',
  defaultCreditLimit: 'contacts.default_credit_limit',
  autoHoldOnCreditExceed: 'contacts.auto_hold_on_credit_exceed',
  requireApprovalForActivation: 'contacts.require_approval_for_activation',
  duplicateCheckOnCreate: 'contacts.duplicate_check_on_create',
  minQualityScoreForActive: 'contacts.min_quality_score_for_active',
  kycExpiryWarningDays: 'contacts.kyc_expiry_warning_days',
  availableTags: 'contacts.available_tags',
} as const
