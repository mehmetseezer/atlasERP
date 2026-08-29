/**
 * 🏭 MRP (Üretim & Malzeme İhtiyaç Planlaması) Zengin Domain Tanımları & SSOT
 */

export const MANUFACTURING_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file',
  },
  confirmed: {
    code: 'confirmed',
    label: 'Onaylandı (Üretime Hazır)',
    badgeColor: 'indigo',
    icon: 'ti ti-player-play',
  },
  done: {
    code: 'done',
    label: 'Üretim Tamamlandı',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
  },
} as const

export type ManufacturingOrderStatus = keyof typeof MANUFACTURING_ORDER_STATUS_DEFINITIONS
export const MANUFACTURING_ORDER_STATUS_KEYS = Object.keys(MANUFACTURING_ORDER_STATUS_DEFINITIONS) as readonly ManufacturingOrderStatus[]

export function isManufacturingOrderStatus(val: unknown): val is ManufacturingOrderStatus {
  return typeof val === 'string' && val in MANUFACTURING_ORDER_STATUS_DEFINITIONS
}

export function getManufacturingOrderStatusMeta(status: unknown) {
  if (isManufacturingOrderStatus(status)) {
    return MANUFACTURING_ORDER_STATUS_DEFINITIONS[status]
  }
  return MANUFACTURING_ORDER_STATUS_DEFINITIONS.draft
}
