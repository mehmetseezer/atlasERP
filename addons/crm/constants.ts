/**
 * 🎯 CRM Modülü Zengin Domain Tanımları & SSOT
 */

export const CRM_STAGE_DEFINITIONS = {
  new: {
    code: 'new',
    label: 'Yeni Talep',
    badgeColor: 'sky',
    accentHex: '#0f6cbd',
    icon: 'ti ti-sparkles',
    defaultProbability: 20,
    isClosed: false,
  },
  qualified: {
    code: 'qualified',
    label: 'Nitelikli Aday',
    badgeColor: 'indigo',
    accentHex: '#5b5fc7',
    icon: 'ti ti-user-check',
    defaultProbability: 40,
    isClosed: false,
  },
  proposition: {
    code: 'proposition',
    label: 'Teklif Aşaması',
    badgeColor: 'amber',
    accentHex: '#d83b01',
    icon: 'ti ti-file-text',
    defaultProbability: 70,
    isClosed: false,
  },
  won: {
    code: 'won',
    label: 'Kazanıldı',
    badgeColor: 'emerald',
    accentHex: '#107c10',
    icon: 'ti ti-trophy',
    defaultProbability: 100,
    isClosed: true,
  },
  lost: {
    code: 'lost',
    label: 'Kaybedildi',
    badgeColor: 'rose',
    accentHex: '#c50f1f',
    icon: 'ti ti-circle-x',
    defaultProbability: 0,
    isClosed: true,
  },
} as const

export type CrmStage = keyof typeof CRM_STAGE_DEFINITIONS
export const CRM_STAGE_KEYS = Object.keys(CRM_STAGE_DEFINITIONS) as readonly CrmStage[]

export function isCrmStage(val: unknown): val is CrmStage {
  return typeof val === 'string' && val in CRM_STAGE_DEFINITIONS
}

export function getCrmStageMeta(stage: unknown) {
  if (isCrmStage(stage)) {
    return CRM_STAGE_DEFINITIONS[stage]
  }
  return CRM_STAGE_DEFINITIONS.new
}

/**
 * ⭐ Fırsat Öncelik Seviyeleri SSOT
 */
export const CRM_PRIORITY_LEVELS = {
  1: { value: 1, label: 'Normal', stars: '★', display: '★ Normal', color: 'slate' },
  2: { value: 2, label: 'Yüksek', stars: '★★', display: '★★ Yüksek', color: 'amber' },
  3: { value: 3, label: 'Çok Yüksek', stars: '★★★', display: '★★★ Çok Yüksek', color: 'rose' },
} as const

export type CrmPriority = keyof typeof CRM_PRIORITY_LEVELS

export function isCrmPriority(val: unknown): val is CrmPriority {
  return typeof val === 'number' && val in CRM_PRIORITY_LEVELS
}

export function getCrmPriorityMeta(priority: unknown) {
  const num = Number(priority)
  if (isCrmPriority(num)) {
    return CRM_PRIORITY_LEVELS[num]
  }
  return CRM_PRIORITY_LEVELS[1]
}

/**
 * 📡 Fırsat Kaynak Kanalları SSOT
 */
export const CRM_LEAD_SOURCES = {
  direct: { code: 'direct', label: 'Doğrudan Başvuru', icon: 'ti ti-building' },
  website: { code: 'website', label: 'Web Sitesi', icon: 'ti ti-world' },
  referral: { code: 'referral', label: 'Referans / Tavsiye', icon: 'ti ti-users' },
  linkedin: { code: 'linkedin', label: 'LinkedIn / Sosyal', icon: 'ti ti-brand-linkedin' },
  cold_call: { code: 'cold_call', label: 'Dış Arama', icon: 'ti ti-phone-outgoing' },
  event: { code: 'event', label: 'Fuar / Etkinlik', icon: 'ti ti-calendar-event' },
  partner: { code: 'partner', label: 'İş Ortağı / Bayi', icon: 'ti ti-affiliate' },
} as const

export type CrmLeadSource = keyof typeof CRM_LEAD_SOURCES

export function isCrmLeadSource(val: unknown): val is CrmLeadSource {
  return typeof val === 'string' && val in CRM_LEAD_SOURCES
}

export function getCrmLeadSourceMeta(source: unknown) {
  if (isCrmLeadSource(source)) {
    return CRM_LEAD_SOURCES[source]
  }
  return CRM_LEAD_SOURCES.direct
}

/**
 * ❌ Kaybetme Nedenleri SSOT
 */
export const CRM_LOST_REASONS = {
  price: { code: 'price', label: 'Fiyat / Bütçe uyumsuzluğu' },
  competitor: { code: 'competitor', label: 'Rakip firma tercih edildi' },
  timing: { code: 'timing', label: 'Proje ertelendi / Zamanlama' },
  scope: { code: 'scope', label: 'Teknik kapsam uyuşmadı' },
  no_response: { code: 'no_response', label: 'Müşteriden geri dönüş alınamadı' },
  other: { code: 'other', label: 'Diğer' },
} as const

export type CrmLostReason = keyof typeof CRM_LOST_REASONS

export function getCrmLostReasonLabel(code: unknown): string | null {
  if (typeof code === 'string' && code in CRM_LOST_REASONS) {
    return CRM_LOST_REASONS[code as CrmLostReason].label
  }
  return typeof code === 'string' && code.trim() ? code.trim() : null
}

/**
 * 📅 CRM Aktivite Türleri SSOT
 */
export const CRM_ACTIVITY_TYPES = {
  call: { code: 'call', label: 'Telefon Görüşmesi', icon: 'ti ti-phone', badgeVariant: 'info' },
  meeting: {
    code: 'meeting',
    label: 'Toplantı / Demo',
    icon: 'ti ti-video',
    badgeVariant: 'purple',
  },
  email: { code: 'email', label: 'E-posta', icon: 'ti ti-mail', badgeVariant: 'indigo' },
  task: { code: 'task', label: 'Görev / Takip', icon: 'ti ti-checkbox', badgeVariant: 'warning' },
  note: { code: 'note', label: 'Dahili Not', icon: 'ti ti-note', badgeVariant: 'neutral' },
} as const

export type CrmActivityType = keyof typeof CRM_ACTIVITY_TYPES

export function isCrmActivityType(val: unknown): val is CrmActivityType {
  return typeof val === 'string' && val in CRM_ACTIVITY_TYPES
}

export function getCrmActivityTypeMeta(type: unknown) {
  if (isCrmActivityType(type)) {
    return CRM_ACTIVITY_TYPES[type]
  }
  return CRM_ACTIVITY_TYPES.note
}

/**
 * ⚙️ CRM Modül Konfigürasyon SSOT
 */
export interface CrmConfig {
  defaultProbability: number
  monthlyQuota: number
  autoCreateContact: boolean
  autoCreateSalesOrder: boolean
  lostReasonRequired: boolean
}

export const DEFAULT_CRM_CONFIG: CrmConfig = {
  defaultProbability: 20,
  monthlyQuota: 250000,
  autoCreateContact: true,
  autoCreateSalesOrder: true,
  lostReasonRequired: true,
} as const
