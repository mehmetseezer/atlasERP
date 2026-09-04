/**
 * 🔬 Kalite Kontrol (Quality Control & CAPA) Zengin Domain Tanımları & SSOT
 */

export const QUALITY_OPERATION_TYPE_DEFINITIONS = {
  receipt: {
    code: 'receipt',
    label: 'Mal Kabul (Satın Alma)',
    badgeColor: 'sky',
    icon: 'ti ti-truck-loading',
  },
  delivery: {
    code: 'delivery',
    label: 'Sevkiyat (Satış Çıkışı)',
    badgeColor: 'indigo',
    icon: 'ti ti-truck-delivery',
  },
  manufacturing: {
    code: 'manufacturing',
    label: 'Üretim Hattı',
    badgeColor: 'amber',
    icon: 'ti ti-tool',
  },
} as const

export type QualityOperationType = keyof typeof QUALITY_OPERATION_TYPE_DEFINITIONS
export const QUALITY_OPERATION_TYPE_KEYS = Object.keys(
  QUALITY_OPERATION_TYPE_DEFINITIONS
) as readonly QualityOperationType[]

export const QUALITY_TEST_TYPE_DEFINITIONS = {
  pass_fail: {
    code: 'pass_fail',
    label: 'Geçti / Kaldı',
    badgeColor: 'emerald',
    icon: 'ti ti-check',
  },
  measure: {
    code: 'measure',
    label: 'Kritik Ölçüm & Tolerans',
    badgeColor: 'blue',
    icon: 'ti ti-ruler-measure',
  },
  instructions: {
    code: 'instructions',
    label: 'Görsel / Talimat Kontrolü',
    badgeColor: 'purple',
    icon: 'ti ti-clipboard-list',
  },
} as const

export type QualityTestType = keyof typeof QUALITY_TEST_TYPE_DEFINITIONS
export const QUALITY_TEST_TYPE_KEYS = Object.keys(
  QUALITY_TEST_TYPE_DEFINITIONS
) as readonly QualityTestType[]

export const QUALITY_CHECK_STATUS_DEFINITIONS = {
  none: {
    code: 'none',
    label: 'Bekliyor',
    badgeColor: 'slate',
    icon: 'ti ti-clock',
    isPending: true,
  },
  pass: {
    code: 'pass',
    label: 'Uygun (Geçti)',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
    isPending: false,
  },
  fail: {
    code: 'fail',
    label: 'Uygunsuz (Kaldı)',
    badgeColor: 'rose',
    icon: 'ti ti-circle-x',
    isPending: false,
  },
} as const

export type QualityCheckStatus = keyof typeof QUALITY_CHECK_STATUS_DEFINITIONS
export const QUALITY_CHECK_STATUS_KEYS = Object.keys(
  QUALITY_CHECK_STATUS_DEFINITIONS
) as readonly QualityCheckStatus[]

export const QUALITY_ALERT_STAGE_DEFINITIONS = {
  new: {
    code: 'new',
    label: 'Yeni Bildirim',
    badgeColor: 'slate',
    icon: 'ti ti-alert-circle',
    isTerminal: false,
  },
  in_progress: {
    code: 'in_progress',
    label: 'İncelemede',
    badgeColor: 'sky',
    icon: 'ti ti-progress',
    isTerminal: false,
  },
  root_cause: {
    code: 'root_cause',
    label: 'Kök Neden Analizi',
    badgeColor: 'amber',
    icon: 'ti ti-microscope',
    isTerminal: false,
  },
  action_taken: {
    code: 'action_taken',
    label: 'Önlem Alındı (DÖF)',
    badgeColor: 'purple',
    icon: 'ti ti-shield-check',
    isTerminal: false,
  },
  solved: {
    code: 'solved',
    label: 'Çözüldü / Kapatıldı',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
    isTerminal: true,
  },
} as const

export type QualityAlertStage = keyof typeof QUALITY_ALERT_STAGE_DEFINITIONS
export const QUALITY_ALERT_STAGE_KEYS = Object.keys(
  QUALITY_ALERT_STAGE_DEFINITIONS
) as readonly QualityAlertStage[]

export const QUALITY_ROOT_CAUSE_DEFINITIONS = {
  supplier: { code: 'supplier', label: 'Tedarikçi Kaynaklı', badgeColor: 'rose' },
  material: { code: 'material', label: 'Hammadde Kusuru', badgeColor: 'orange' },
  machine: { code: 'machine', label: 'Makine / Ekipman', badgeColor: 'amber' },
  operator: { code: 'operator', label: 'Operatör Hatası', badgeColor: 'blue' },
  design: { code: 'design', label: 'Tasarım / Spesifikasyon', badgeColor: 'purple' },
  process: { code: 'process', label: 'Proses / Yöntem', badgeColor: 'indigo' },
  internal: { code: 'internal', label: 'İç Süreç Hatası', badgeColor: 'slate' },
} as const

export type QualityRootCauseType = keyof typeof QUALITY_ROOT_CAUSE_DEFINITIONS
export const QUALITY_ROOT_CAUSE_KEYS = Object.keys(
  QUALITY_ROOT_CAUSE_DEFINITIONS
) as readonly QualityRootCauseType[]

export const QUALITY_PRIORITY_DEFINITIONS = {
  1: { level: 1, label: 'Düşük', badgeColor: 'slate', icon: 'ti ti-arrow-down' },
  2: { level: 2, label: 'Normal', badgeColor: 'sky', icon: 'ti ti-minus' },
  3: { level: 3, label: 'Yüksek / Kritik', badgeColor: 'rose', icon: 'ti ti-flame' },
} as const

export type QualityPriorityLevel = keyof typeof QUALITY_PRIORITY_DEFINITIONS

export const DEFAULT_QUALITY_CONFIG = {
  pointCodePrefix: 'QCP',
  checkCodePrefix: 'QC',
  alertCodePrefix: 'QA',
  defaultToleranceUnit: 'mm',
  defaultTeam: 'IQC',
} as const

export function isQualityOperationType(val: unknown): val is QualityOperationType {
  return typeof val === 'string' && val in QUALITY_OPERATION_TYPE_DEFINITIONS
}

export function isQualityTestType(val: unknown): val is QualityTestType {
  return typeof val === 'string' && val in QUALITY_TEST_TYPE_DEFINITIONS
}

export function isQualityCheckStatus(val: unknown): val is QualityCheckStatus {
  return typeof val === 'string' && val in QUALITY_CHECK_STATUS_DEFINITIONS
}

export function isQualityAlertStage(val: unknown): val is QualityAlertStage {
  return typeof val === 'string' && val in QUALITY_ALERT_STAGE_DEFINITIONS
}

export function isQualityRootCauseType(val: unknown): val is QualityRootCauseType {
  return typeof val === 'string' && val in QUALITY_ROOT_CAUSE_DEFINITIONS
}

export function isQualityPriorityLevel(val: unknown): val is QualityPriorityLevel {
  return typeof val === 'number' && val in QUALITY_PRIORITY_DEFINITIONS
}

export function getQualityOperationTypeMeta(type: unknown) {
  if (isQualityOperationType(type)) {
    return QUALITY_OPERATION_TYPE_DEFINITIONS[type]
  }
  return QUALITY_OPERATION_TYPE_DEFINITIONS.receipt
}

export function getQualityTestTypeMeta(type: unknown) {
  if (isQualityTestType(type)) {
    return QUALITY_TEST_TYPE_DEFINITIONS[type]
  }
  return QUALITY_TEST_TYPE_DEFINITIONS.pass_fail
}

export function getQualityCheckStatusMeta(status: unknown) {
  if (isQualityCheckStatus(status)) {
    return QUALITY_CHECK_STATUS_DEFINITIONS[status]
  }
  return QUALITY_CHECK_STATUS_DEFINITIONS.none
}

export function getQualityAlertStageMeta(stage: unknown) {
  if (isQualityAlertStage(stage)) {
    return QUALITY_ALERT_STAGE_DEFINITIONS[stage]
  }
  return QUALITY_ALERT_STAGE_DEFINITIONS.new
}

export function getQualityRootCauseMeta(cause: unknown) {
  if (isQualityRootCauseType(cause)) {
    return QUALITY_ROOT_CAUSE_DEFINITIONS[cause]
  }
  return QUALITY_ROOT_CAUSE_DEFINITIONS.process
}

export function getQualityPriorityMeta(priority: unknown) {
  const p = Number(priority)
  if (isQualityPriorityLevel(p)) {
    return QUALITY_PRIORITY_DEFINITIONS[p]
  }
  return QUALITY_PRIORITY_DEFINITIONS[2]
}
