/**
 * 📦 Ürün & Hizmet Kataloğu Zengin Domain Tanımları & SSOT
 */

// ── 1. Ürün Tipleri (Product Types) ─────────────────────────────────────────────
export const PRODUCT_TYPE_DEFINITIONS = {
  storable: {
    code: 'storable',
    label: 'Stoklu Ürün (Fiziksel)',
    badgeColor: 'emerald',
    icon: 'ti ti-box',
    tracksInventory: true,
    description: 'Depoda fiziki miktarı takip edilen ve sayımı yapılan stoklu mamul/ticari mal',
  },
  consumable: {
    code: 'consumable',
    label: 'Sarf Malzemesi',
    badgeColor: 'amber',
    icon: 'ti ti-tool',
    tracksInventory: false,
    description: 'Depo miktarı takip edilmeyen, anında tüketilen sarf malzemeleri',
  },
  service: {
    code: 'service',
    label: 'Hizmet Paketi / Danışmanlık',
    badgeColor: 'sky',
    icon: 'ti ti-briefcase',
    tracksInventory: false,
    description: 'Fiziksel olmayan, işçilik, danışmanlık veya servis hizmeti',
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

// ── 2. Ürün Durumları (Product Status) ──────────────────────────────────────────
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
export const PRODUCT_STATUS_KEYS = Object.keys(
  PRODUCT_STATUS_DEFINITIONS
) as readonly ProductStatus[]

export function isProductStatus(val: unknown): val is ProductStatus {
  return typeof val === 'string' && val in PRODUCT_STATUS_DEFINITIONS
}

export function getProductStatusMeta(status: unknown) {
  if (isProductStatus(status)) {
    return PRODUCT_STATUS_DEFINITIONS[status]
  }
  return PRODUCT_STATUS_DEFINITIONS.active
}

// ── 3. Ürün İzlenebilirlik Türü (Traceability & Tracking) ───────────────────────
export const PRODUCT_TRACKING_DEFINITIONS = {
  none: {
    code: 'none',
    label: 'İzleme Yok',
    description: 'Genel miktar bazında basit stok takibi',
    icon: 'ti ti-package',
    isTraceable: false,
  },
  lot: {
    code: 'lot',
    label: 'Parti / Lot Takibi',
    description: 'Üretim veya tedarik partileri bazında izleme',
    icon: 'ti ti-barcode',
    isTraceable: true,
  },
  serial: {
    code: 'serial',
    label: 'Benzersiz Seri No',
    description: 'Her adet için tekil seri numarası (1 Adet/SN)',
    icon: 'ti ti-qrcode',
    isTraceable: true,
  },
} as const

export type ProductTrackingType = keyof typeof PRODUCT_TRACKING_DEFINITIONS
export const PRODUCT_TRACKING_KEYS = Object.keys(
  PRODUCT_TRACKING_DEFINITIONS
) as readonly ProductTrackingType[]

export function isProductTrackingType(val: unknown): val is ProductTrackingType {
  return typeof val === 'string' && val in PRODUCT_TRACKING_DEFINITIONS
}

export function getProductTrackingMeta(tracking: unknown) {
  if (isProductTrackingType(tracking)) {
    return PRODUCT_TRACKING_DEFINITIONS[tracking]
  }
  return PRODUCT_TRACKING_DEFINITIONS.none
}

// ── 4. Fiyat Listesi Hesaplama Yöntemleri (Pricelist Rules) ─────────────────────
export const PRICELIST_DISCOUNT_POLICY_DEFINITIONS = {
  with_discount: {
    code: 'with_discount',
    label: 'İskontoyu Fiyat Üzerinde Göster',
    badgeColor: 'emerald',
  },
  without_discount: {
    code: 'without_discount',
    label: 'İskontoyu Doğrudan Fiyata Yedir',
    badgeColor: 'indigo',
  },
} as const

export type PricelistDiscountPolicy = keyof typeof PRICELIST_DISCOUNT_POLICY_DEFINITIONS

export function isPricelistDiscountPolicy(val: unknown): val is PricelistDiscountPolicy {
  return typeof val === 'string' && val in PRICELIST_DISCOUNT_POLICY_DEFINITIONS
}

export const PRICELIST_COMPUTE_PRICE_DEFINITIONS = {
  percentage: {
    code: 'percentage',
    label: 'Yüzdesel İskonto (%)',
  },
  fixed: {
    code: 'fixed',
    label: 'Sabit Özel Fiyat (₺)',
  },
} as const

export type PricelistComputePrice = keyof typeof PRICELIST_COMPUTE_PRICE_DEFINITIONS

export function isPricelistComputePrice(val: unknown): val is PricelistComputePrice {
  return typeof val === 'string' && val in PRICELIST_COMPUTE_PRICE_DEFINITIONS
}

// ── 5. Varsayılan Ürün Modül Konfigürasyonu (SSOT) ──────────────────────────────
export const DEFAULT_PRODUCT_CONFIG = {
  defaultUnitOfMeasure: 'Adet',
  autoGenerateBarcode: true,
  barcodePrefix: '290',
  defaultVatRate: 20,
  defaultCurrency: 'TRY',
} as const
