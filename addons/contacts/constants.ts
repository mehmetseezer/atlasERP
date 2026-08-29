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
