import type { ScopedTable } from '@atlas/sdk'
import type { AttributeDisplay, BarcodeType, Lifecycle, ProductType, TrackingType } from '../domain/product.ts'
import type { PriceBasis } from '../domain/price-formula.ts'

export type BrandRow = {
  id: string
  company_id: string
  name: string
  website: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type CategoryRow = {
  id: string
  company_id: string
  code: string
  name: string
  parent_id: string | null
  default_tax_group_id: string | null
  version: number
  created_at: string
  updated_at: string
}

export type AttributeRow = {
  id: string
  company_id: string
  name: string
  display: AttributeDisplay
  sequence: number
  version: number
  created_at: string
  updated_at: string
}

export type AttributeValueRow = {
  id: string
  company_id: string
  attribute_id: string
  code: string
  name: string
  color_hex: string
  sequence: number
}

export type TemplateRow = {
  id: string
  company_id: string
  code: string
  name: string
  description: string
  type: ProductType
  category_id: string | null
  brand_id: string | null
  uom_code: string
  sale_uom_code: string
  purchase_uom_code: string
  gtip_code: string
  can_be_sold: number
  can_be_purchased: number
  can_be_manufactured: number
  tracking: TrackingType
  shelf_life_days: number | null
  weight: string | null
  volume: string | null
  dimensions: string
  lifecycle: Lifecycle
  tax_group_id: string | null
  standard_cost: string | null
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type TemplateAttributeRow = {
  company_id: string
  template_id: string
  attribute_id: string
  value_id: string
}

export type VariantRow = {
  id: string
  company_id: string
  template_id: string
  code: string
  combination: string
  name_suffix: string
  weight: string | null
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type BarcodeRow = {
  id: string
  company_id: string
  variant_id: string
  barcode: string
  type: BarcodeType
  uom_code: string | null
  qty: string
  is_primary: number
  created_at: string
}

export type ConversionRow = {
  id: string
  company_id: string
  template_id: string
  from_uom_code: string
  to_uom_code: string
  factor: string
  created_at: string
}

export type TaxGroupRow = {
  id: string
  company_id: string
  code: string
  name: string
  sale_tax_ids: string
  purchase_tax_ids: string
  otv_list: string
  withholding_code: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type PricelistRow = {
  id: string
  company_id: string
  code: string
  name: string
  currency_code: string
  type: 'sale'
  valid_from: string
  valid_to: string
  includes_tax: number
  priority: number
  is_default: number
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type PricelistItemRow = {
  id: string
  company_id: string
  pricelist_id: string
  applies_to: 'all' | 'category' | 'template' | 'variant'
  target_id: string | null
  min_qty: string
  uom_code: string | null
  /** `basis` 'fixed' değilse '0' */
  price: string
  basis: PriceBasis
  base_pricelist_id: string | null
  percent: string
  round_to: string
  valid_from: string
  valid_to: string
  created_at: string
  updated_at: string
}

export type ImageRow = {
  id: string
  company_id: string
  template_id: string
  file_id: string
  file_name: string
  sequence: number
  created_at: string
}

export type SettingsRow = {
  id: string
  company_id: string
  variant_code_pattern: string
  default_tax_group_id: string | null
  default_uom_code: string
  internal_barcode_prefix: string
  phase_out_purchase: 'allow' | 'block'
  price_notify_user_ids: string
  obsolete_notify_user_ids: string
  version: number
  updated_at: string
}

export interface ProductTables {
  readonly categories: ScopedTable<CategoryRow>
  readonly attributes: ScopedTable<AttributeRow>
  readonly values: ScopedTable<AttributeValueRow>
  readonly templates: ScopedTable<TemplateRow>
  readonly templateAttributes: ScopedTable<TemplateAttributeRow>
  readonly variants: ScopedTable<VariantRow>
  readonly barcodes: ScopedTable<BarcodeRow>
  readonly conversions: ScopedTable<ConversionRow>
  readonly taxGroups: ScopedTable<TaxGroupRow>
  readonly pricelists: ScopedTable<PricelistRow>
  readonly items: ScopedTable<PricelistItemRow>
  readonly settings: ScopedTable<SettingsRow>
  readonly images: ScopedTable<ImageRow>
  readonly brands: ScopedTable<BrandRow>
  // atlas:table-types
}
