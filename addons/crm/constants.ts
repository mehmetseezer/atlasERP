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
