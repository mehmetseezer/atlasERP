import type { RegisterContext } from '@atlas/sdk'
import type {
  AttributeRow,
  AttributeValueRow,
  BarcodeRow,
  CategoryRow,
  ConversionRow,
  PricelistItemRow,
  PricelistRow,
  SettingsRow,
  TaxGroupRow,
  ProductTables,
  TemplateAttributeRow,
  TemplateRow,
  VariantRow,
} from '../application/rows.ts'
// atlas:row-imports

export function productTables(data: RegisterContext['data']): ProductTables {
  return {
    categories: data.table<CategoryRow>('product_categories'),
    attributes: data.table<AttributeRow>('product_attributes'),
    values: data.table<AttributeValueRow>('product_attribute_values'),
    templates: data.table<TemplateRow>('product_templates'),
    templateAttributes: data.table<TemplateAttributeRow>('product_template_attributes'),
    variants: data.table<VariantRow>('product_variants'),
    barcodes: data.table<BarcodeRow>('product_barcodes'),
    conversions: data.table<ConversionRow>('product_uom_conversions'),
    taxGroups: data.table<TaxGroupRow>('product_tax_groups'),
    pricelists: data.table<PricelistRow>('product_pricelists'),
    items: data.table<PricelistItemRow>('product_pricelist_items'),
    settings: data.table<SettingsRow>('product_settings'),
    // atlas:tables
  }
}
