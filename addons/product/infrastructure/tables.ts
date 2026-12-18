import type { RegisterContext } from '@atlas/sdk'
import type {
  AttributeRow,
  AttributeValueRow,
  BarcodeRow,
  CategoryRow,
  ConversionRow,
  ProductTables,
  TemplateAttributeRow,
  TemplateRow,
  VariantRow,
} from '../application/rows.ts'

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
  }
}
