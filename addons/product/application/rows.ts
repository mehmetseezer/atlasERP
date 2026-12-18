import type { ScopedTable } from '@atlas/sdk'
import type { AttributeDisplay, BarcodeType, Lifecycle, ProductType, TrackingType } from '../domain/product.ts'

export type CategoryRow = {
  id: string
  company_id: string
  code: string
  name: string
  parent_id: string | null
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

export interface ProductTables {
  readonly categories: ScopedTable<CategoryRow>
  readonly attributes: ScopedTable<AttributeRow>
  readonly values: ScopedTable<AttributeValueRow>
  readonly templates: ScopedTable<TemplateRow>
  readonly templateAttributes: ScopedTable<TemplateAttributeRow>
  readonly variants: ScopedTable<VariantRow>
  readonly barcodes: ScopedTable<BarcodeRow>
  readonly conversions: ScopedTable<ConversionRow>
}
