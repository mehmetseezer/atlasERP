/**
 * Single Source of Truth (SSOT) — Enterprise Product Management Domain Constants.
 * Aligned with SAP S/4HANA Material Types, Dynamics 365 SCM & Oracle Product Hub.
 */

export const PRODUCT_TYPES = [
  'storable',
  'consumable',
  'service',
  'raw_material',
  'semi_finished',
  'finished_good',
  'packaging',
  'bundle',
  'software_license',
  'fixed_asset',
] as const

export type ProductType = (typeof PRODUCT_TYPES)[number]

export interface ProductTypeDefinition {
  code: ProductType
  label: string
  sapCode: string
  icon: string
  isPhysical: boolean
  isStockTracked: boolean
}

export const PRODUCT_TYPE_DEFINITIONS: Record<ProductType, ProductTypeDefinition> = {
  storable: {
    code: 'storable',
    label: 'Stoklu Ürün (Fiziksel)',
    sapCode: 'HAWA',
    icon: 'ti-package',
    isPhysical: true,
    isStockTracked: true,
  },
  finished_good: {
    code: 'finished_good',
    label: 'Mamul (Üretim)',
    sapCode: 'FERT',
    icon: 'ti-box',
    isPhysical: true,
    isStockTracked: true,
  },
  semi_finished: {
    code: 'semi_finished',
    label: 'Yarı Mamul',
    sapCode: 'HALB',
    icon: 'ti-components',
    isPhysical: true,
    isStockTracked: true,
  },
  raw_material: {
    code: 'raw_material',
    label: 'Hammadde',
    sapCode: 'ROH',
    icon: 'ti-cubes',
    isPhysical: true,
    isStockTracked: true,
  },
  consumable: {
    code: 'consumable',
    label: 'Sarf Malzemesi',
    sapCode: 'HIBE',
    icon: 'ti-tools',
    isPhysical: true,
    isStockTracked: false,
  },
  packaging: {
    code: 'packaging',
    label: 'Ambalaj Malzemesi',
    sapCode: 'VERP',
    icon: 'ti-box-seam',
    isPhysical: true,
    isStockTracked: true,
  },
  bundle: {
    code: 'bundle',
    label: 'Kit / Paket Ürün',
    sapCode: 'KMAT',
    icon: 'ti-packages',
    isPhysical: true,
    isStockTracked: false,
  },
  service: {
    code: 'service',
    label: 'Hizmet / Danışmanlık',
    sapCode: 'DIEN',
    icon: 'ti-briefcase',
    isPhysical: false,
    isStockTracked: false,
  },
  software_license: {
    code: 'software_license',
    label: 'Yazılım & Dijital Lisans',
    sapCode: 'DIGI',
    icon: 'ti-key',
    isPhysical: false,
    isStockTracked: false,
  },
  fixed_asset: {
    code: 'fixed_asset',
    label: 'Demirbaş / Sabit Kıymet',
    sapCode: 'ANLA',
    icon: 'ti-building-warehouse',
    isPhysical: true,
    isStockTracked: false,
  },
}

export const PRODUCT_STATUSES = ['active', 'draft', 'inactive'] as const
export type ProductStatus = (typeof PRODUCT_STATUSES)[number]

export const PRODUCT_TRACKING_TYPES = ['none', 'lot', 'serial'] as const
export type ProductTrackingType = (typeof PRODUCT_TRACKING_TYPES)[number]

export const PRODUCT_LIFECYCLE_STAGES = [
  'draft',
  'in_review',
  'approved',
  'active',
  'temporarily_inactive',
  'eol',
  'archived',
] as const

export type ProductLifecycleStage = (typeof PRODUCT_LIFECYCLE_STAGES)[number]

export interface ProductLifecycleDefinition {
  code: ProductLifecycleStage
  label: string
  icon: string
  color: string
  badgeVariant: 'neutral' | 'warning' | 'info' | 'success' | 'danger'
}

export const PRODUCT_LIFECYCLE_DEFINITIONS: Record<
  ProductLifecycleStage,
  ProductLifecycleDefinition
> = {
  draft: {
    code: 'draft',
    label: 'Taslak',
    icon: 'ti-file-pencil',
    color: '#6b7280',
    badgeVariant: 'neutral',
  },
  in_review: {
    code: 'in_review',
    label: 'Onay Bekliyor',
    icon: 'ti-clock',
    color: '#d97706',
    badgeVariant: 'warning',
  },
  approved: {
    code: 'approved',
    label: 'Onaylandı',
    icon: 'ti-discount-check',
    color: '#2563eb',
    badgeVariant: 'info',
  },
  active: {
    code: 'active',
    label: 'Aktif',
    icon: 'ti-circle-check',
    color: '#107c10',
    badgeVariant: 'success',
  },
  temporarily_inactive: {
    code: 'temporarily_inactive',
    label: 'Geçici Pasif',
    icon: 'ti-player-pause',
    color: '#ca8a04',
    badgeVariant: 'warning',
  },
  eol: {
    code: 'eol',
    label: 'Üretim Sonu (EOL)',
    icon: 'ti-alert-triangle',
    color: '#dc2626',
    badgeVariant: 'danger',
  },
  archived: {
    code: 'archived',
    label: 'Arşivlendi',
    icon: 'ti-archive',
    color: '#4b5563',
    badgeVariant: 'neutral',
  },
}

export const PRODUCT_RELATION_TYPES = {
  alternative: { code: 'alternative', label: 'Alternatif Ürün' },
  substitute: { code: 'substitute', label: 'Muadil / Eşdeğer' },
  spare_part: { code: 'spare_part', label: 'Yedek Parça' },
  accessory: { code: 'accessory', label: 'Aksesuar / Tamamlayıcı' },
  bundle_component: { code: 'bundle_component', label: 'Kit / Paket Bileşeni' },
} as const

export type ProductRelationType = keyof typeof PRODUCT_RELATION_TYPES

export const PRODUCT_CHANNELS = {
  erp_direct: { code: 'erp_direct', label: 'Kurumsal ERP & Satış', icon: 'ti-building' },
  b2b_portal: { code: 'b2b_portal', label: 'B2B Bayi Portalı', icon: 'ti-world' },
  pos_retail: { code: 'pos_retail', label: 'Perakende Kasa (POS)', icon: 'ti-device-desktop' },
  ecommerce: { code: 'ecommerce', label: 'E-Ticaret Mağazası', icon: 'ti-shopping-cart' },
  marketplace: { code: 'marketplace', label: 'Pazaryeri Entegrasyonu', icon: 'ti-building-store' },
} as const

export const ATTRIBUTE_DATA_TYPES = [
  { code: 'select', label: 'Seçenek Listesi (Varyant Boyutu)' },
  { code: 'color', label: 'Renk Paleti (Swatch)' },
  { code: 'text', label: 'Metin (Teknik Değer)' },
  { code: 'number', label: 'Sayısal Değer' },
  { code: 'measurement', label: 'Ölçü + Birim (V, W, mm, kg)' },
  { code: 'boolean', label: 'Evet / Hayır' },
] as const

export const ATTRIBUTE_GROUPS = [
  'Genel Bilgiler',
  'Teknik Özellikler',
  'Fiziksel Özellikler',
  'Lojistik & Ambalaj',
  'Güvenlik & Sertifikasyon',
  'Ticari & Kanal',
] as const

export type PricelistDiscountPolicy = 'with_discount' | 'without_discount'
export type PricelistComputePrice = 'percentage' | 'fixed'

export const DEFAULT_PRODUCT_PARAMETERS: Record<string, string> = {
  // 1. Coding & Number Sequences
  sku_prefix: 'PRD',
  sku_auto_generate: '0',
  barcode_prefix: '869',
  auto_generate_barcode: '0',
  enforce_unique_barcode: '1',
  enforce_gs1_checkdigit: '1',
  // 2. Variants & Templates
  default_product_type: 'storable',
  max_variant_combinations: '100',
  variant_sku_pattern: '{SKU}-{SEQ}',
  allow_variant_price_override: '1',
  // 3. Commercial & Costing
  default_tax_rate: '20',
  default_costing_method: 'avco',
  min_margin_alert_pct: '10',
  default_warranty_months: '24',
  default_country_of_origin: 'Türkiye',
  // 4. PLM Governance & Quality Gates
  default_lifecycle_stage: 'active',
  require_approval_for_active: '0',
  min_quality_score_for_active: '50',
  require_category: '0',
  require_brand: '0',
  revision_prefix: 'REV',
  // 5. Inventory & Traceability
  default_uom: 'Adet',
  default_tracking_type: 'none',
  default_lead_time_days: '3',
  default_shelf_life_alert_days: '30',
}

export function isProductType(val: unknown): val is ProductType {
  return typeof val === 'string' && (PRODUCT_TYPES as readonly string[]).includes(val)
}

export function isProductStatus(val: unknown): val is ProductStatus {
  return typeof val === 'string' && (PRODUCT_STATUSES as readonly string[]).includes(val)
}

export function isProductTrackingType(val: unknown): val is ProductTrackingType {
  return typeof val === 'string' && (PRODUCT_TRACKING_TYPES as readonly string[]).includes(val)
}

export function isProductLifecycleStage(val: unknown): val is ProductLifecycleStage {
  return typeof val === 'string' && (PRODUCT_LIFECYCLE_STAGES as readonly string[]).includes(val)
}

export function isProductRelationType(val: unknown): val is ProductRelationType {
  return typeof val === 'string' && val in PRODUCT_RELATION_TYPES
}

export function isPricelistDiscountPolicy(val: unknown): val is PricelistDiscountPolicy {
  return val === 'with_discount' || val === 'without_discount'
}

export function isPricelistComputePrice(val: unknown): val is PricelistComputePrice {
  return val === 'percentage' || val === 'fixed'
}

export function getProductTypeMeta(type?: string | null): ProductTypeDefinition {
  if (isProductType(type)) return PRODUCT_TYPE_DEFINITIONS[type]
  return PRODUCT_TYPE_DEFINITIONS.storable
}

export function getProductStatusMeta(status?: string | null) {
  switch (status) {
    case 'draft':
      return { label: 'Taslak', variant: 'neutral' as const }
    case 'inactive':
      return { label: 'Pasif', variant: 'danger' as const }
    default:
      return { label: 'Aktif', variant: 'success' as const }
  }
}

export function getProductTrackingMeta(tracking?: string | null) {
  switch (tracking) {
    case 'lot':
      return { label: 'Lot / Parti', variant: 'info' as const }
    case 'serial':
      return { label: 'Benzersiz Seri No', variant: 'indigo' as const }
    default:
      return { label: 'Takipsiz', variant: 'neutral' as const }
  }
}

export function getLifecycleMeta(stage?: string | null): ProductLifecycleDefinition {
  if (isProductLifecycleStage(stage)) return PRODUCT_LIFECYCLE_DEFINITIONS[stage]
  return PRODUCT_LIFECYCLE_DEFINITIONS.active
}
