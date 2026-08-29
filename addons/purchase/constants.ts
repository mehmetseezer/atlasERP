/**
 * 🛒 Satın Alma Siparişleri Zengin Domain Tanımları & SSOT
 */

export const PURCHASE_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Talep / Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file',
  },
  confirmed: {
    code: 'confirmed',
    label: 'Onaylandı (Mal Kabul)',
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

export type PurchaseOrderStatus = keyof typeof PURCHASE_ORDER_STATUS_DEFINITIONS
export const PURCHASE_ORDER_STATUS_KEYS = Object.keys(PURCHASE_ORDER_STATUS_DEFINITIONS) as readonly PurchaseOrderStatus[]

export function isPurchaseOrderStatus(val: unknown): val is PurchaseOrderStatus {
  return typeof val === 'string' && val in PURCHASE_ORDER_STATUS_DEFINITIONS
}

export function getPurchaseOrderStatusMeta(status: unknown) {
  if (isPurchaseOrderStatus(status)) {
    return PURCHASE_ORDER_STATUS_DEFINITIONS[status]
  }
  return PURCHASE_ORDER_STATUS_DEFINITIONS.draft
}
