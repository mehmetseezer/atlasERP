/**
 * 🎫 Helpdesk (Destek Masası) Zengin Domain Tanımları & SSOT
 */

export const HELPDESK_PRIORITY_DEFINITIONS = {
  low: {
    code: 'low',
    label: 'Düşük',
    badgeColor: 'emerald',
    icon: 'ti ti-arrow-down',
  },
  medium: {
    code: 'medium',
    label: 'Normal',
    badgeColor: 'sky',
    icon: 'ti ti-minus',
  },
  high: {
    code: 'high',
    label: 'Yüksek',
    badgeColor: 'amber',
    icon: 'ti ti-arrow-up',
  },
  urgent: {
    code: 'urgent',
    label: 'Acil',
    badgeColor: 'rose',
    icon: 'ti ti-flame',
  },
} as const

export type HelpdeskPriority = keyof typeof HELPDESK_PRIORITY_DEFINITIONS
export const HELPDESK_PRIORITY_KEYS = Object.keys(HELPDESK_PRIORITY_DEFINITIONS) as readonly HelpdeskPriority[]

export function isHelpdeskPriority(val: unknown): val is HelpdeskPriority {
  return typeof val === 'string' && val in HELPDESK_PRIORITY_DEFINITIONS
}

export function getHelpdeskPriorityMeta(priority: unknown) {
  if (isHelpdeskPriority(priority)) {
    return HELPDESK_PRIORITY_DEFINITIONS[priority]
  }
  return HELPDESK_PRIORITY_DEFINITIONS.medium
}

export const HELPDESK_DEFAULT_STAGES = [
  { name: 'Yeni Talep', sequence: 1, isClosing: false },
  { name: 'İşlemde / İnceleniyor', sequence: 2, isClosing: false },
  { name: 'Müşteri Yanıtı Bekleniyor', sequence: 3, isClosing: false },
  { name: 'Çözüldü', sequence: 4, isClosing: true },
  { name: 'Kapandı', sequence: 5, isClosing: true },
] as const
