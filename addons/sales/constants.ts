/**
 * 💼 Satış Siparişleri & Teklif Yönetimi Zengin Domain Tanımları & SSOT
 */

export const SALES_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Teklif / Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file-pencil',
  },
  sent: {
    code: 'sent',
    label: 'Teklif Gönderildi',
    badgeColor: 'sky',
    icon: 'ti ti-send',
  },
  confirmed: {
    code: 'confirmed',
    label: 'Onaylandı (Sipariş)',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
  done: {
    code: 'done',
    label: 'Tamamlandı (Teslim)',
    badgeColor: 'teal',
    icon: 'ti ti-package',
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
  },
} as const

export type SalesOrderStatus = keyof typeof SALES_ORDER_STATUS_DEFINITIONS
export const SALES_ORDER_STATUS_KEYS = Object.keys(SALES_ORDER_STATUS_DEFINITIONS) as readonly SalesOrderStatus[]

export function isSalesOrderStatus(val: unknown): val is SalesOrderStatus {
  return typeof val === 'string' && val in SALES_ORDER_STATUS_DEFINITIONS
}

export function getSalesOrderStatusMeta(status: unknown) {
  if (isSalesOrderStatus(status)) {
    return SALES_ORDER_STATUS_DEFINITIONS[status]
  }
  return SALES_ORDER_STATUS_DEFINITIONS.draft
}
