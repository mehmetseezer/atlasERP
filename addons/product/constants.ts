/**
 * 📦 Ürün & Hizmet Kataloğu Zengin Domain Tanımları & SSOT
 */

export const PRODUCT_TYPE_DEFINITIONS = {
  storable: {
    code: 'storable',
    label: 'Stoklu Ürün (Fiziksel)',
    badgeColor: 'emerald',
    icon: 'ti ti-box',
    tracksInventory: true,
  },
  service: {
    code: 'service',
    label: 'Hizmet Paketi / Danışmanlık',
    badgeColor: 'sky',
    icon: 'ti ti-briefcase',
    tracksInventory: false,
  },
} as const

export type ProductType = keyof typeof PRODUCT_TYPE_DEFINITIONS
export const PRODUCT_TYPE_KEYS = Object.keys(PRODUCT_TYPE_DEFINITIONS) as readonly ProductType[]

export function isProductType(val: unknown): val is ProductType {
  return typeof val === 'string' && val in PRODUCT_TYPE_DEFINITIONS
}

export function getProductTypeMeta(type: unknown) {
  if (isProductType(type)) {
    return PRODUCT_TYPE_DEFINITIONS[type]
  }
  return PRODUCT_TYPE_DEFINITIONS.storable
}

export const PRODUCT_STATUS_DEFINITIONS = {
  active: {
    code: 'active',
    label: 'Aktif (Kullanımda)',
    badgeColor: 'emerald',
    icon: 'ti ti-circle-check',
  },
  draft: {
    code: 'draft',
    label: 'Taslak',
    badgeColor: 'slate',
    icon: 'ti ti-file',
  },
  archived: {
    code: 'archived',
    label: 'Arşivlendi (Kullanım Dışı)',
    badgeColor: 'rose',
    icon: 'ti ti-archive',
  },
} as const

export type ProductStatus = keyof typeof PRODUCT_STATUS_DEFINITIONS
export const PRODUCT_STATUS_KEYS = Object.keys(PRODUCT_STATUS_DEFINITIONS) as readonly ProductStatus[]

export function isProductStatus(val: unknown): val is ProductStatus {
  return typeof val === 'string' && val in PRODUCT_STATUS_DEFINITIONS
}

export function getProductStatusMeta(status: unknown) {
  if (isProductStatus(status)) {
    return PRODUCT_STATUS_DEFINITIONS[status]
  }
  return PRODUCT_STATUS_DEFINITIONS.active
}

/**
 * 🏷️ Ürün İzlenebilirlik Türü Tanımları (Traceability)
 */
export const PRODUCT_TRACKING_DEFINITIONS = {
  none: {
    code: 'none',
    label: 'İzleme Yok',
    description: 'Genel miktar bazında basit stok takibi',
    icon: 'ti ti-package',
  },
  lot: {
    code: 'lot',
    label: 'Parti / Lot Takibi',
    description: 'Üretim veya tedarik partileri bazında izleme',
    icon: 'ti ti-barcode',
  },
  serial: {
    code: 'serial',
    label: 'Benzersiz Seri No',
    description: 'Her adet için tekil seri numarası (1 Adet/SN)',
    icon: 'ti ti-qrcode',
  },
} as const

export type ProductTrackingType = keyof typeof PRODUCT_TRACKING_DEFINITIONS
export const PRODUCT_TRACKING_KEYS = Object.keys(PRODUCT_TRACKING_DEFINITIONS) as readonly ProductTrackingType[]

export function isProductTrackingType(val: unknown): val is ProductTrackingType {
  return typeof val === 'string' && val in PRODUCT_TRACKING_DEFINITIONS
}
