/**
 * 👥 Cari & Kişi Yönetimi Zengin Domain Tanımları & SSOT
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

/**
 * 🏷️ Cari Rol Tanımları (Müşteri & Tedarikçi)
 */
export const CONTACT_ROLE_DEFINITIONS = {
  customer: { code: 'customer', label: 'Müşteri', badgeColor: 'emerald' },
  supplier: { code: 'supplier', label: 'Tedarikçi', badgeColor: 'indigo' },
} as const

export type ContactRole = keyof typeof CONTACT_ROLE_DEFINITIONS

/**
 * 📄 Cari Ekstre Belge Türleri
 */
export const LEDGER_DOCUMENT_TYPES = {
  invoice: { code: 'invoice', label: 'Müşteri Satış Faturası' },
  bill: { code: 'bill', label: 'Tedarikçi Alış Faturası' },
  payment: { code: 'payment', label: 'Ödeme / Tahsilat' },
} as const

export type LedgerDocumentType = keyof typeof LEDGER_DOCUMENT_TYPES

