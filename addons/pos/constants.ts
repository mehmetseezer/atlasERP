/**
 * 🛒 POS (Kasa & Perakende Satış) Zengin Domain Tanımları & SSOT
 */

export const POS_SESSION_STATUS_DEFINITIONS = {
  opened: {
    code: 'opened',
    label: 'Açık (Satış Yapılabilir)',
    badgeColor: 'emerald',
    icon: 'ti ti-lock-open',
  },
  closed: {
    code: 'closed',
    label: 'Kapatıldı (Gün Sonu Yapıldı)',
    badgeColor: 'slate',
    icon: 'ti ti-lock',
  },
} as const

export type PosSessionStatus = keyof typeof POS_SESSION_STATUS_DEFINITIONS
export const POS_SESSION_STATUS_KEYS = Object.keys(POS_SESSION_STATUS_DEFINITIONS) as readonly PosSessionStatus[]

export function isPosSessionStatus(val: unknown): val is PosSessionStatus {
  return typeof val === 'string' && val in POS_SESSION_STATUS_DEFINITIONS
}

export const POS_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Bekliyor',
    badgeColor: 'slate',
    icon: 'ti ti-clock',
  },
  paid: {
    code: 'paid',
    label: 'Ödendi & Tamamlandı',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal / İade Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
  },
} as const

export type PosOrderStatus = keyof typeof POS_ORDER_STATUS_DEFINITIONS

export function isPosOrderStatus(val: unknown): val is PosOrderStatus {
  return typeof val === 'string' && val in POS_ORDER_STATUS_DEFINITIONS
}

export const POS_PAYMENT_METHODS = {
  cash: {
    code: 'cash',
    label: 'Nakit (Kasa)',
    icon: 'ti ti-cash',
    badgeColor: 'emerald',
  },
  credit_card: {
    code: 'credit_card',
    label: 'Kredi Kartı / POS',
    icon: 'ti ti-credit-card',
    badgeColor: 'sky',
  },
  customer_account: {
    code: 'customer_account',
    label: 'Cari Hesap (Açık Hesap)',
    icon: 'ti ti-user',
    badgeColor: 'indigo',
  },
  split: {
    code: 'split',
    label: 'Parçalı Ödeme',
    icon: 'ti ti-arrows-split',
    badgeColor: 'teal',
  },
} as const

export type PosPaymentMethod = keyof typeof POS_PAYMENT_METHODS

export function isPosPaymentMethod(val: unknown): val is PosPaymentMethod {
  return typeof val === 'string' && val in POS_PAYMENT_METHODS
}
