/**
 * 🏭 MRP (Üretim & Malzeme İhtiyaç Planlaması) Zengin Domain Tanımları & SSOT
 */

// ── 1. Üretim Emri Durum Tanımları (Manufacturing Order Status) ─────────────────
export const MANUFACTURING_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Taslak',
    badgeColor: 'neutral',
    icon: 'ti ti-pencil',
    isClosed: false,
    canProduce: false,
    canCancel: true,
  },
  waiting_materials: {
    code: 'waiting_materials',
    label: 'Hammadde Bekliyor',
    badgeColor: 'rose',
    icon: 'ti ti-alert-triangle',
    isClosed: false,
    canProduce: false,
    canCancel: true,
  },
  confirmed: {
    code: 'confirmed',
    label: 'Hazır (Onaylandı)',
    badgeColor: 'azure',
    icon: 'ti ti-clock',
    isClosed: false,
    canProduce: true,
    canCancel: true,
  },
  in_progress: {
    code: 'in_progress',
    label: 'Üretimde / İşleniyor',
    badgeColor: 'amber',
    icon: 'ti ti-player-play',
    isClosed: false,
    canProduce: true,
    canCancel: true,
  },
  done: {
    code: 'done',
    label: 'Tamamlandı (Stoka Girdi)',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
    isClosed: true,
    canProduce: false,
    canCancel: false,
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
    isClosed: true,
    canProduce: false,
    canCancel: false,
  },
} as const

export type ManufacturingOrderStatus = keyof typeof MANUFACTURING_ORDER_STATUS_DEFINITIONS
export const MANUFACTURING_ORDER_STATUS_KEYS = Object.keys(
  MANUFACTURING_ORDER_STATUS_DEFINITIONS
) as readonly ManufacturingOrderStatus[]

export function isManufacturingOrderStatus(val: unknown): val is ManufacturingOrderStatus {
  return typeof val === 'string' && val in MANUFACTURING_ORDER_STATUS_DEFINITIONS
}

export function getManufacturingOrderStatusMeta(status: unknown) {
  if (isManufacturingOrderStatus(status)) {
    return MANUFACTURING_ORDER_STATUS_DEFINITIONS[status]
  }
  return MANUFACTURING_ORDER_STATUS_DEFINITIONS.draft
}

// ── 2. Ürün Reçetesi Tipleri (Bill of Materials Type) ───────────────────────────
export const BOM_TYPE_DEFINITIONS = {
  manufacture: {
    code: 'manufacture',
    label: 'Bu Ürünü İmal Et',
    badgeColor: 'indigo',
    icon: 'ti ti-building-factory-2',
    description: 'Bileşenlerden nihai mamul üretim montajı',
  },
  kit: {
    code: 'kit',
    label: 'Kit / Set (Sanal Montaj)',
    badgeColor: 'purple',
    icon: 'ti ti-packages',
    description: 'Fiziksel üretim yapılmadan paket halinde satılan ürün seti',
  },
  subcontract: {
    code: 'subcontract',
    label: 'Fason Üretim (Dış Kaynak)',
    badgeColor: 'teal',
    icon: 'ti ti-truck-delivery',
    description: 'Dış tedarikçide işlenen fason üretim operasyonu',
  },
} as const

export type BomType = keyof typeof BOM_TYPE_DEFINITIONS
export const BOM_TYPE_KEYS = Object.keys(BOM_TYPE_DEFINITIONS) as readonly BomType[]

export function isBomType(val: unknown): val is BomType {
  return typeof val === 'string' && val in BOM_TYPE_DEFINITIONS
}

export function getBomTypeMeta(type: unknown) {
  if (isBomType(type)) {
    return BOM_TYPE_DEFINITIONS[type]
  }
  return BOM_TYPE_DEFINITIONS.manufacture
}

// ── 3. Operasyon Durum Tanımları (Operation Status) ─────────────────────────────
export const OPERATION_STATUS_DEFINITIONS = {
  pending: {
    code: 'pending',
    label: 'Beklemede',
    badgeColor: 'neutral',
    icon: 'ti ti-clock',
  },
  in_progress: {
    code: 'in_progress',
    label: 'İşleniyor',
    badgeColor: 'amber',
    icon: 'ti ti-player-play',
  },
  done: {
    code: 'done',
    label: 'Tamamlandı',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
  blocked: {
    code: 'blocked',
    label: 'Engellendi / Arıza',
    badgeColor: 'rose',
    icon: 'ti ti-alert-triangle',
  },
} as const

export type OperationStatus = keyof typeof OPERATION_STATUS_DEFINITIONS
export const OPERATION_STATUS_KEYS = Object.keys(
  OPERATION_STATUS_DEFINITIONS
) as readonly OperationStatus[]

export function isOperationStatus(val: unknown): val is OperationStatus {
  return typeof val === 'string' && val in OPERATION_STATUS_DEFINITIONS
}

export function getOperationStatusMeta(status: unknown) {
  if (isOperationStatus(status)) {
    return OPERATION_STATUS_DEFINITIONS[status]
  }
  return OPERATION_STATUS_DEFINITIONS.pending
}

// ── 4. Bakım & Arıza Türleri (Maintenance Types) ────────────────────────────────
export const MAINTENANCE_TYPE_DEFINITIONS = {
  corrective: {
    code: 'corrective',
    label: 'Düzeltici / Arıza Bakımı',
    badgeColor: 'rose',
    icon: 'ti ti-tool',
    description: 'Makine veya ekipman arızası sonrası yapılan müdahale',
  },
  preventive: {
    code: 'preventive',
    label: 'Önleyici / Periyodik Bakım',
    badgeColor: 'blue',
    icon: 'ti ti-calendar-time',
    description: 'Planlı ve düzenli ekipman koruma bakımı',
  },
} as const

export type MaintenanceType = keyof typeof MAINTENANCE_TYPE_DEFINITIONS
export const MAINTENANCE_TYPE_KEYS = Object.keys(
  MAINTENANCE_TYPE_DEFINITIONS
) as readonly MaintenanceType[]

export function isMaintenanceType(val: unknown): val is MaintenanceType {
  return typeof val === 'string' && val in MAINTENANCE_TYPE_DEFINITIONS
}

export function getMaintenanceTypeMeta(type: unknown) {
  if (isMaintenanceType(type)) {
    return MAINTENANCE_TYPE_DEFINITIONS[type]
  }
  return MAINTENANCE_TYPE_DEFINITIONS.corrective
}

// ── 5. Bakım Aşamaları (Maintenance Stages / Kanban) ────────────────────────────
export const MAINTENANCE_STAGE_DEFINITIONS = {
  new: {
    code: 'new',
    label: 'Yeni Talep',
    badgeColor: 'blue',
    icon: 'ti ti-sparkles',
    isResolved: false,
  },
  in_progress: {
    code: 'in_progress',
    label: 'Bakımda / Onarılıyor',
    badgeColor: 'amber',
    icon: 'ti ti-hammer',
    isResolved: false,
  },
  repaired: {
    code: 'repaired',
    label: 'Tamamlandı / Çalışır',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
    isResolved: true,
  },
  scrap: {
    code: 'scrap',
    label: 'Hurda / Servis Dışı',
    badgeColor: 'slate',
    icon: 'ti ti-trash',
    isResolved: true,
  },
} as const

export type MaintenanceStage = keyof typeof MAINTENANCE_STAGE_DEFINITIONS
export const MAINTENANCE_STAGE_KEYS = Object.keys(
  MAINTENANCE_STAGE_DEFINITIONS
) as readonly MaintenanceStage[]

export function isMaintenanceStage(val: unknown): val is MaintenanceStage {
  return typeof val === 'string' && val in MAINTENANCE_STAGE_DEFINITIONS
}

export function getMaintenanceStageMeta(stage: unknown) {
  if (isMaintenanceStage(stage)) {
    return MAINTENANCE_STAGE_DEFINITIONS[stage]
  }
  return MAINTENANCE_STAGE_DEFINITIONS.new
}

// ── 6. Bakım Öncelik Seviyeleri (Maintenance Priorities) ────────────────────────
export const MAINTENANCE_PRIORITY_DEFINITIONS = {
  1: {
    code: 1,
    label: 'Düşük',
    badgeColor: 'slate',
    icon: 'ti ti-arrow-down',
  },
  2: {
    code: 2,
    label: 'Normal',
    badgeColor: 'blue',
    icon: 'ti ti-minus',
  },
  3: {
    code: 3,
    label: 'Yüksek',
    badgeColor: 'amber',
    icon: 'ti ti-arrow-up',
  },
  4: {
    code: 4,
    label: 'Acil / Kritik',
    badgeColor: 'rose',
    icon: 'ti ti-alert-triangle',
  },
} as const

export type MaintenancePriority = keyof typeof MAINTENANCE_PRIORITY_DEFINITIONS

export function isMaintenancePriority(val: unknown): val is MaintenancePriority {
  return typeof val === 'number' && val in MAINTENANCE_PRIORITY_DEFINITIONS
}

export function getMaintenancePriorityMeta(priority: unknown) {
  const p = Number(priority)
  if (isMaintenancePriority(p)) {
    return MAINTENANCE_PRIORITY_DEFINITIONS[p]
  }
  return MAINTENANCE_PRIORITY_DEFINITIONS[2]
}

// ── 7. Varsayılan MRP Modül Konfigürasyonu (SSOT) ──────────────────────────────
export const DEFAULT_MRP_CONFIG = {
  orderPrefix: 'MO-',
  bomPrefix: 'BOM-',
  maintenancePrefix: 'MNT-',
  autoConsume: true,
  standardOeeTarget: 85,
  shiftHours: 9,
  defaultWorkcenterCost: 250.0,
  defaultWorkcenterCapacity: 1.0,
  defaultEfficiencyPercent: 100.0,
} as const
