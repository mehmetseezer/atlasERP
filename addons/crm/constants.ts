/**
 * 🎯 CRM Modülü Zengin Domain Tanımları & SSOT
 */

export const CRM_STAGE_DEFINITIONS = {
  new: {
    code: 'new',
    label: 'Yeni Talep',
    badgeColor: 'sky',
    icon: 'ti ti-sparkles',
    defaultProbability: 20,
    isClosed: false,
  },
  qualified: {
    code: 'qualified',
    label: 'Nitelikli Aday',
    badgeColor: 'indigo',
    icon: 'ti ti-user-check',
    defaultProbability: 40,
    isClosed: false,
  },
  proposition: {
    code: 'proposition',
    label: 'Teklif Aşaması',
    badgeColor: 'amber',
    icon: 'ti ti-file-text',
    defaultProbability: 70,
    isClosed: false,
  },
  won: {
    code: 'won',
    label: 'Kazanıldı',
    badgeColor: 'emerald',
    icon: 'ti ti-trophy',
    defaultProbability: 100,
    isClosed: true,
  },
  lost: {
    code: 'lost',
    label: 'Kaybedildi',
    badgeColor: 'rose',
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
 * ⚙️ CRM Modül Konfigürasyon SSOT
 */
export interface CrmConfig {
  defaultProbability: number
  autoCreateContact: boolean
  autoCreateSalesOrder: boolean
  lostReasonRequired: boolean
}

export const DEFAULT_CRM_CONFIG: CrmConfig = {
  defaultProbability: 20,
  autoCreateContact: true,
  autoCreateSalesOrder: true,
  lostReasonRequired: true,
} as const
