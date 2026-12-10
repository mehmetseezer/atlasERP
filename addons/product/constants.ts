/**
 * 📦 Enterprise Product Management / PIM Domain Constants & SSOT
 */

// ── 1. Ürün Tipleri (Enterprise Product Types — Backward Compatible) ────────────
export const PRODUCT_TYPE_DEFINITIONS = {
  storable: {
    code: 'storable',
    label: 'Stoklu Ürün (Fiziksel)',
    badgeColor: 'emerald',
    icon: 'ti ti-box',
    tracksInventory: true,
    description: 'Depoda fiziki miktarı takip edilen ve sayımı yapılan stoklu mamul/ticari mal',
  },
  raw_material: {
    code: 'raw_material',
    label: 'Hammadde',
    badgeColor: 'amber',
    icon: 'ti ti-components',
    tracksInventory: true,
    description: 'Üretim reçetelerinde (BOM) tüketilen temel hammadde ve bileşenler',
  },
  semi_finished: {
    code: 'semi_finished',
    label: 'Yarı Mamul',
    badgeColor: 'indigo',
    icon: 'ti ti-assembly',
    tracksInventory: true,
    description: 'Ara üretim aşamasından geçmiş, nihai ürüne girecek yarı mamul',
  },
  finished_good: {
    code: 'finished_good',
    label: 'Üretim Mamulü',
    badgeColor: 'emerald',
    icon: 'ti ti-package',
    tracksInventory: true,
    description: 'Kendi tesislerinde üretilen ve satışa sunulan nihai mamul',
  },
  kit_bundle: {
    code: 'kit_bundle',
    label: 'Kit / Bundle Paket',
    badgeColor: 'purple',
    icon: 'ti ti-packages',
    tracksInventory: false,
    description: 'Birden fazla bileşenden oluşan ticari satış veya promosyon paketi',
  },
  consumable: {
    code: 'consumable',
    label: 'Sarf Malzemesi',
    badgeColor: 'amber',
    icon: 'ti ti-tool',
    tracksInventory: false,
    description: 'Depo miktarı takip edilmeyen, anında tüketilen sarf malzemeleri',
  },
  packaging: {
    code: 'packaging',
    label: 'Ambalaj Malzemesi',
    badgeColor: 'slate',
    icon: 'ti ti-box-seam',
    tracksInventory: true,
    description: 'Koli, palet, etiket ve sevk ambalaj malzemeleri',
  },
  service: {
    code: 'service',
    label: 'Hizmet / Danışmanlık',
    badgeColor: 'sky',
    icon: 'ti ti-briefcase',
    tracksInventory: false,
    description: 'Fiziksel olmayan işçilik, bakım, danışmanlık veya kurulum hizmeti',
  },
  software_license: {
    code: 'software_license',
    label: 'Yazılım Lisansı / Dijital',
    badgeColor: 'indigo',
    icon: 'ti ti-key',
    tracksInventory: false,
    description: 'Dijital ürün, SaaS aboneliği veya kurumsal yazılım lisansı',
  },
  fixed_asset: {
    code: 'fixed_asset',
    label: 'Demirbaş / Sabit Kıymet',
    badgeColor: 'slate',
    icon: 'ti ti-device-desktop',
    tracksInventory: false,
    description: 'Amortismana tabi makine, ekipman ve kurumsal demirbaş',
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

// ── 2. Ürün Durumları (Operational Status) ──────────────────────────────────────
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

// ── 3. Enterprise Product Lifecycle (PLM State Machine) ─────────────────────────
export const PRODUCT_LIFECYCLE_DEFINITIONS = {
  draft: {
    code: 'draft',
    label: 'Taslak',
    badgeClass: 'bg-[#f3f4f6] text-[#4b5563]',
    dotHex: '#6b7280',
    operationalStatus: 'draft' as ProductStatus,
  },
  in_review: {
    code: 'in_review',
    label: 'Onay Bekliyor',
    badgeClass: 'bg-[#fff4ce] text-[#8a5a00]',
    dotHex: '#d47500',
    operationalStatus: 'draft' as ProductStatus,
  },
  approved: {
    code: 'approved',
    label: 'Onaylandı',
    badgeClass: 'bg-[#dbeafe] text-[#0f6cbd]',
    dotHex: '#0f6cbd',
    operationalStatus: 'draft' as ProductStatus,
  },
  active: {
    code: 'active',
    label: 'Aktif',
    badgeClass: 'bg-[#dff6dd] text-[#107c10]',
    dotHex: '#107c10',
    operationalStatus: 'active' as ProductStatus,
  },
  inactive: {
    code: 'inactive',
    label: 'Geçici Pasif',
    badgeClass: 'bg-[#f3f4f6] text-[#374151]',
    dotHex: '#6b7280',
    operationalStatus: 'draft' as ProductStatus,
  },
  eol: {
    code: 'eol',
    label: 'Üretim Sonu (EOL)',
    badgeClass: 'bg-[#fff4ce] text-[#8a5a00]',
    dotHex: '#d83b01',
    operationalStatus: 'active' as ProductStatus,
  },
  archived: {
    code: 'archived',
    label: 'Arşivlendi',
    badgeClass: 'bg-[#fde7e9] text-[#c50f1f]',
    dotHex: '#c50f1f',
    operationalStatus: 'archived' as ProductStatus,
  },
} as const

export type ProductLifecycleStage = keyof typeof PRODUCT_LIFECYCLE_DEFINITIONS

export const PRODUCT_LIFECYCLE_TRANSITIONS: Record<
  ProductLifecycleStage,
  readonly ProductLifecycleStage[]
> = {
  draft: ['in_review', 'active', 'archived'],
  in_review: ['approved', 'draft', 'archived'],
  approved: ['active', 'draft', 'archived'],
  active: ['inactive', 'eol', 'archived'],
  inactive: ['active', 'eol', 'archived'],
  eol: ['active', 'archived'],
  archived: ['draft'],
}

export function isProductLifecycleStage(val: unknown): val is ProductLifecycleStage {
  return typeof val === 'string' && val in PRODUCT_LIFECYCLE_DEFINITIONS
}

export function getProductLifecycleMeta(stage: unknown) {
  if (isProductLifecycleStage(stage)) {
    return PRODUCT_LIFECYCLE_DEFINITIONS[stage]
  }
  return PRODUCT_LIFECYCLE_DEFINITIONS.active
}

// ── 4. Ürün İlişki Türleri (Alternative / Substitute / Bundle / Spare Part) ─────
export const PRODUCT_RELATION_TYPES = {
  alternative: { code: 'alternative', label: 'Alternatif Ürün', icon: 'ti ti-arrows-exchange' },
  substitute: { code: 'substitute', label: 'İkame Ürün', icon: 'ti ti-replace' },
  accessory: { code: 'accessory', label: 'Aksesuar / Tamamlayıcı', icon: 'ti ti-plug' },
  spare_part: { code: 'spare_part', label: 'Yedek Parça', icon: 'ti ti-settings-cog' },
  bundle_component: {
    code: 'bundle_component',
    label: 'Kit / Bundle Bileşeni',
    icon: 'ti ti-packages',
  },
  upsell: { code: 'upsell', label: 'Üst Model / Çapraz Satış', icon: 'ti ti-arrow-up-right' },
} as const

export type ProductRelationType = keyof typeof PRODUCT_RELATION_TYPES

export function isProductRelationType(val: unknown): val is ProductRelationType {
  return typeof val === 'string' && val in PRODUCT_RELATION_TYPES
}

// ── 5. Satış Kanalları (Akeneo PIM Channels) ────────────────────────────────────
export const PRODUCT_CHANNELS = {
  erp: { code: 'erp', label: 'ERP İç Satış', icon: 'ti ti-building-store' },
  b2b_portal: { code: 'b2b_portal', label: 'B2B Bayi Portalı', icon: 'ti ti-users-group' },
  ecommerce: { code: 'ecommerce', label: 'E-Ticaret Mağaza', icon: 'ti ti-shopping-bag' },
  pos: { code: 'pos', label: 'Perakende Kasa (POS)', icon: 'ti ti-device-ipad-dollar' },
  marketplace: { code: 'marketplace', label: 'Pazaryeri (Marketplace)', icon: 'ti ti-world' },
} as const

export type ProductChannelCode = keyof typeof PRODUCT_CHANNELS

// ── 6. Ürün İzlenebilirlik Türü (Traceability & Tracking) ───────────────────────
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

// ── 7. Fiyat Listesi Hesaplama Yöntemleri ───────────────────────────────────────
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

export const DEFAULT_PRODUCT_CONFIG = {
  defaultUnitOfMeasure: 'Adet',
  autoGenerateBarcode: true,
  barcodePrefix: '290',
  defaultVatRate: 20,
  defaultCurrency: 'TRY',
} as const
