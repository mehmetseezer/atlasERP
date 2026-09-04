/**
 * 📦 Stok & Depo Modülü Zengin Domain Tanımları & SSOT
 */

export const STOCK_LOCATION_TYPE_DEFINITIONS = {
  internal: {
    code: 'internal',
    label: 'Dahili Depo (Fiziksel)',
    badgeColor: 'emerald',
    icon: 'ti ti-building-warehouse',
    affectsStockOnHand: true,
  },
  supplier: {
    code: 'supplier',
    label: 'Tedarikçi Giriş Lokasyonu',
    badgeColor: 'indigo',
    icon: 'ti ti-truck-delivery',
    affectsStockOnHand: false,
  },
  customer: {
    code: 'customer',
    label: 'Müşteri Çıkış Lokasyonu',
    badgeColor: 'sky',
    icon: 'ti ti-user-share',
    affectsStockOnHand: false,
  },
  transit: {
    code: 'transit',
    label: 'Kayıp / Fire / Sayım / Transfer',
    badgeColor: 'amber',
    icon: 'ti ti-arrows-transfer-down',
    affectsStockOnHand: false,
  },
} as const

export type StockLocationType = keyof typeof STOCK_LOCATION_TYPE_DEFINITIONS
export const STOCK_LOCATION_TYPE_KEYS = Object.keys(
  STOCK_LOCATION_TYPE_DEFINITIONS
) as readonly StockLocationType[]

export const STOCK_MOVE_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file',
    isTerminal: false,
  },
  pending: {
    code: 'pending',
    label: 'Beklemede',
    badgeColor: 'amber',
    icon: 'ti ti-clock',
    isTerminal: false,
  },
  done: {
    code: 'done',
    label: 'Tamamlandı',
    badgeColor: 'emerald',
    icon: 'ti ti-check',
    isTerminal: true,
  },
  cancelled: {
    code: 'cancelled',
    label: 'İptal Edildi',
    badgeColor: 'rose',
    icon: 'ti ti-ban',
    isTerminal: true,
  },
} as const

export type StockMoveStatus = keyof typeof STOCK_MOVE_STATUS_DEFINITIONS
export const STOCK_MOVE_STATUS_KEYS = Object.keys(
  STOCK_MOVE_STATUS_DEFINITIONS
) as readonly StockMoveStatus[]

export const STOCK_TRANSFER_STATUS_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file',
  },
  waiting: {
    code: 'waiting',
    label: 'Önceki İşlemi Bekliyor',
    badgeColor: 'amber',
    icon: 'ti ti-hourglass',
  },
  ready: {
    code: 'ready',
    label: 'Hazır / Bekliyor',
    badgeColor: 'sky',
    icon: 'ti ti-clock',
  },
  done: {
    code: 'done',
    label: 'Tamamlandı',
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

export type StockTransferStatus = keyof typeof STOCK_TRANSFER_STATUS_DEFINITIONS
export const STOCK_TRANSFER_STATUS_KEYS = Object.keys(
  STOCK_TRANSFER_STATUS_DEFINITIONS
) as readonly StockTransferStatus[]

/**
 * 🏷️ SKT & Lot Durum Tanımları
 */
export const LOT_EXPIRATION_STATUS_DEFINITIONS = {
  valid: {
    code: 'valid',
    label: 'Uygun / Geçerli',
    badgeColor: 'emerald',
    icon: 'ti ti-check',
  },
  expiring_soon: {
    code: 'expiring_soon',
    label: 'SKT Yaklaşıyor (≤30 gün)',
    badgeColor: 'amber',
    icon: 'ti ti-clock',
  },
  expired: {
    code: 'expired',
    label: 'Süresi Doldu',
    badgeColor: 'rose',
    icon: 'ti ti-alert-triangle',
  },
  none: {
    code: 'none',
    label: 'Takipsiz',
    badgeColor: 'slate',
    icon: 'ti ti-minus',
  },
} as const

export type LotExpirationStatus = keyof typeof LOT_EXPIRATION_STATUS_DEFINITIONS
export const LOT_EXPIRATION_STATUS_KEYS = Object.keys(
  LOT_EXPIRATION_STATUS_DEFINITIONS
) as readonly LotExpirationStatus[]

export const DEFAULT_STOCK_CONFIG = {
  allowNegativeStock: false,
  autoConfirmMovements: true,
  defaultLocation: 'Ana Depo (WH/Stock)',
  trackLots: true,
  trackExpiration: true,
  alertDaysBeforeExpiry: 30,
  autoReserveStock: true,
  transferPrefix: 'TRF',
} as const

export function isStockLocationType(val: unknown): val is StockLocationType {
  return typeof val === 'string' && val in STOCK_LOCATION_TYPE_DEFINITIONS
}

export function isStockMoveStatus(val: unknown): val is StockMoveStatus {
  return typeof val === 'string' && val in STOCK_MOVE_STATUS_DEFINITIONS
}

export function isStockTransferStatus(val: unknown): val is StockTransferStatus {
  return typeof val === 'string' && val in STOCK_TRANSFER_STATUS_DEFINITIONS
}

export function isLotExpirationStatus(val: unknown): val is LotExpirationStatus {
  return typeof val === 'string' && val in LOT_EXPIRATION_STATUS_DEFINITIONS
}

export function getStockLocationTypeMeta(type: unknown) {
  if (isStockLocationType(type)) {
    return STOCK_LOCATION_TYPE_DEFINITIONS[type]
  }
  return STOCK_LOCATION_TYPE_DEFINITIONS.internal
}

export function getStockMoveStatusMeta(status: unknown) {
  if (isStockMoveStatus(status)) {
    return STOCK_MOVE_STATUS_DEFINITIONS[status]
  }
  return STOCK_MOVE_STATUS_DEFINITIONS.draft
}

export function getStockTransferStatusMeta(status: unknown) {
  if (isStockTransferStatus(status)) {
    return STOCK_TRANSFER_STATUS_DEFINITIONS[status]
  }
  return STOCK_TRANSFER_STATUS_DEFINITIONS.ready
}

export function getLotExpirationStatusMeta(status: unknown) {
  if (isLotExpirationStatus(status)) {
    return LOT_EXPIRATION_STATUS_DEFINITIONS[status]
  }
  return LOT_EXPIRATION_STATUS_DEFINITIONS.none
}
