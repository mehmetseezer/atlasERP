/**
 * 🛒 Satın Alma Siparişleri Zengin Domain Tanımları & SSOT
 */

export const PURCHASE_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Talep / Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file',
    isTerminal: false,
    canConfirm: true,
    canCancel: true,
  },
  to_approve: {
    code: 'to_approve',
    label: 'Yönetici Onayı Bekliyor',
    badgeColor: 'amber',
    icon: 'ti ti-shield-lock',
    isTerminal: false,
    canConfirm: true,
    canCancel: true,
  },
  confirmed: {
    code: 'confirmed',
    label: 'Onaylandı (Mal Kabul)',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
    isTerminal: false,
    canConfirm: false,
    canCancel: true,
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
    isTerminal: true,
    canConfirm: false,
    canCancel: false,
  },
} as const

export type PurchaseOrderStatus = keyof typeof PURCHASE_ORDER_STATUS_DEFINITIONS
export const PURCHASE_ORDER_STATUS_KEYS = Object.keys(
  PURCHASE_ORDER_STATUS_DEFINITIONS
) as readonly PurchaseOrderStatus[]

export const PURCHASE_PAYMENT_TERM_DEFINITIONS = {
  'immediate': {
    code: 'immediate',
    label: 'Peşin / Anında',
    days: 0,
  },
  '15_days': {
    code: '15_days',
    label: '15 Gün Vadeli',
    days: 15,
  },
  '30_days': {
    code: '30_days',
    label: '30 Gün Vadeli',
    days: 30,
  },
  '45_days': {
    code: '45_days',
    label: '45 Gün Vadeli',
    days: 45,
  },
  '60_days': {
    code: '60_days',
    label: '60 Gün Vadeli',
    days: 60,
  },
  '90_days': {
    code: '90_days',
    label: '90 Gün Vadeli',
    days: 90,
  },
} as const

export type PurchasePaymentTerm = keyof typeof PURCHASE_PAYMENT_TERM_DEFINITIONS
export const PURCHASE_PAYMENT_TERM_KEYS = Object.keys(
  PURCHASE_PAYMENT_TERM_DEFINITIONS
) as readonly PurchasePaymentTerm[]

export const DEFAULT_PURCHASE_CONFIG = {
  orderPrefix: 'PO',
  defaultPaymentTerm: '30_days' as PurchasePaymentTerm,
  autoReceipt: true,
  approvalLimit: 50000,
  threeWayMatching: true,
} as const

export function isPurchaseOrderStatus(val: unknown): val is PurchaseOrderStatus {
  return typeof val === 'string' && val in PURCHASE_ORDER_STATUS_DEFINITIONS
}

export function isPurchasePaymentTerm(val: unknown): val is PurchasePaymentTerm {
  return typeof val === 'string' && val in PURCHASE_PAYMENT_TERM_DEFINITIONS
}

export function getPurchaseOrderStatusMeta(status: unknown) {
  if (isPurchaseOrderStatus(status)) {
    return PURCHASE_ORDER_STATUS_DEFINITIONS[status]
  }
  return PURCHASE_ORDER_STATUS_DEFINITIONS.draft
}

export function getPurchasePaymentTermMeta(term: unknown) {
  if (isPurchasePaymentTerm(term)) {
    return PURCHASE_PAYMENT_TERM_DEFINITIONS[term]
  }
  return PURCHASE_PAYMENT_TERM_DEFINITIONS['30_days']
}
