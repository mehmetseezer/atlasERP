/**
 * 🛒 POS (Kasa & Perakende Satış) Zengin Domain Tanımları & SSOT
 */

// ── 1. Kasa Oturum Durum Tanımları (POS Session Status) ─────────────────────────
export const POS_SESSION_STATUS_DEFINITIONS = {
  opened: {
    code: 'opened',
    label: 'Açık (Satış Yapılabilir)',
    badgeColor: 'emerald',
    icon: 'ti ti-lock-open',
    isOpen: true,
  },
  closed: {
    code: 'closed',
    label: 'Kapatıldı (Gün Sonu Yapıldı)',
    badgeColor: 'slate',
    icon: 'ti ti-lock',
    isOpen: false,
  },
} as const

export type PosSessionStatus = keyof typeof POS_SESSION_STATUS_DEFINITIONS
export const POS_SESSION_STATUS_KEYS = Object.keys(
  POS_SESSION_STATUS_DEFINITIONS
) as readonly PosSessionStatus[]

export function isPosSessionStatus(val: unknown): val is PosSessionStatus {
  return typeof val === 'string' && val in POS_SESSION_STATUS_DEFINITIONS
}

export function getPosSessionStatusMeta(status: unknown) {
  if (isPosSessionStatus(status)) {
    return POS_SESSION_STATUS_DEFINITIONS[status]
  }
  return POS_SESSION_STATUS_DEFINITIONS.opened
}

// ── 2. Kasa Satış Fişi Durum Tanımları (POS Order Status) ────────────────────────
export const POS_ORDER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Bekliyor (Açık Sepet)',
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
export const POS_ORDER_STATUS_KEYS = Object.keys(
  POS_ORDER_STATUS_DEFINITIONS
) as readonly PosOrderStatus[]

export function isPosOrderStatus(val: unknown): val is PosOrderStatus {
  return typeof val === 'string' && val in POS_ORDER_STATUS_DEFINITIONS
}

export function getPosOrderStatusMeta(status: unknown) {
  if (isPosOrderStatus(status)) {
    return POS_ORDER_STATUS_DEFINITIONS[status]
  }
  return POS_ORDER_STATUS_DEFINITIONS.paid
}

// ── 3. POS Ödeme Yöntemleri (Payment Methods) ──────────────────────────────────
export const POS_PAYMENT_METHODS = {
  cash: {
    code: 'cash',
    label: 'Nakit (Kasa)',
    icon: 'ti ti-cash',
    badgeColor: 'emerald',
    accountCode: '100', // 100 Kasa Hesabı
  },
  credit_card: {
    code: 'credit_card',
    label: 'Kredi Kartı / POS',
    icon: 'ti ti-credit-card',
    badgeColor: 'sky',
    accountCode: '108', // 108 Diğer Hazır Değerler / POS
  },
  customer_account: {
    code: 'customer_account',
    label: 'Cari Hesap (Açık Hesap)',
    icon: 'ti ti-user',
    badgeColor: 'indigo',
    accountCode: '120', // 120 Alıcılar
  },
  split: {
    code: 'split',
    label: 'Parçalı Ödeme',
    icon: 'ti ti-arrows-split',
    badgeColor: 'teal',
    accountCode: '100',
  },
} as const

export type PosPaymentMethod = keyof typeof POS_PAYMENT_METHODS
export const POS_PAYMENT_METHOD_KEYS = Object.keys(
  POS_PAYMENT_METHODS
) as readonly PosPaymentMethod[]

export function isPosPaymentMethod(val: unknown): val is PosPaymentMethod {
  return typeof val === 'string' && val in POS_PAYMENT_METHODS
}

export function getPosPaymentMethodMeta(method: unknown) {
  if (isPosPaymentMethod(method)) {
    return POS_PAYMENT_METHODS[method]
  }
  return POS_PAYMENT_METHODS.cash
}

// ── 4. Varsayılan POS Modül Konfigürasyonu (SSOT) ──────────────────────────────
export const DEFAULT_POS_CONFIG = {
  sessionPrefix: 'POS',
  orderPrefix: 'POS-ORD',
  defaultOpeningCash: 1000.0,
  defaultCashierName: 'Kasa Personeli (Admin)',
  defaultPaymentMethod: 'cash' as PosPaymentMethod,
  currency: 'TRY',
} as const
