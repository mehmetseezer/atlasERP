/**
 * 🎫 Helpdesk (Destek Masası) Zengin Domain Tanımları & SSOT
 */

export const HELPDESK_PRIORITY_DEFINITIONS = {
  low: {
    code: 'low',
    label: 'Düşük',
    badgeColor: 'slate',
    icon: 'ti ti-arrow-down',
    defaultResponseHours: 8,
    defaultResolveHours: 48,
  },
  medium: {
    code: 'medium',
    label: 'Standart / Orta',
    badgeColor: 'sky',
    icon: 'ti ti-minus',
    defaultResponseHours: 4,
    defaultResolveHours: 24,
  },
  high: {
    code: 'high',
    label: 'Yüksek',
    badgeColor: 'amber',
    icon: 'ti ti-arrow-up',
    defaultResponseHours: 2,
    defaultResolveHours: 12,
  },
  urgent: {
    code: 'urgent',
    label: 'Acil / Kritik',
    badgeColor: 'rose',
    icon: 'ti ti-flame',
    defaultResponseHours: 1,
    defaultResolveHours: 4,
  },
} as const

export type HelpdeskPriority = keyof typeof HELPDESK_PRIORITY_DEFINITIONS
export const HELPDESK_PRIORITY_KEYS = Object.keys(
  HELPDESK_PRIORITY_DEFINITIONS
) as readonly HelpdeskPriority[]

export function isHelpdeskPriority(val: unknown): val is HelpdeskPriority {
  return typeof val === 'string' && val in HELPDESK_PRIORITY_DEFINITIONS
}

export function getHelpdeskPriorityMeta(priority: unknown) {
  if (isHelpdeskPriority(priority)) {
    return HELPDESK_PRIORITY_DEFINITIONS[priority]
  }
  return HELPDESK_PRIORITY_DEFINITIONS.medium
}

export const HELPDESK_DEFAULT_ASSIGNEE = 'Destek Ekibi'

export const HELPDESK_DEFAULT_STAGES = [
  { name: 'Yeni Talep', sequence: 1, isCloseStage: false, color: '#3b82f6' },
  { name: 'İşlemde / İnceleniyor', sequence: 2, isCloseStage: false, color: '#6366f1' },
  { name: 'Müşteri Yanıtı Bekleniyor', sequence: 3, isCloseStage: false, color: '#f59e0b' },
  { name: 'Çözüldü', sequence: 4, isCloseStage: true, color: '#10b981' },
  { name: 'Kapandı', sequence: 5, isCloseStage: true, color: '#64748b' },
] as const

export const HELPDESK_DEFAULT_SLA_POLICIES = [
  {
    name: 'Kritik / Acil SLA',
    priority: 'urgent',
    targetResponseHours: 1.0,
    targetResolveHours: 4.0,
    description: 'Üretim duruşu veya kritik sistem arızaları',
  },
  {
    name: 'Yüksek Öncelikli SLA',
    priority: 'high',
    targetResponseHours: 2.0,
    targetResolveHours: 12.0,
    description: 'Önemli iş aksaklıkları ve cihaz arızaları',
  },
  {
    name: 'Standart / Orta SLA',
    priority: 'medium',
    targetResponseHours: 4.0,
    targetResolveHours: 24.0,
    description: 'Rutin teknik destek ve kullanım soruları',
  },
  {
    name: 'Düşük Öncelikli SLA',
    priority: 'low',
    targetResponseHours: 8.0,
    targetResolveHours: 48.0,
    description: 'Bilgi talebi ve geliştirme önerileri',
  },
] as const
