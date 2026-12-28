/**
 * product modülünün public yüzeyi (PDF 4.3). Diğer modüller yalnızca buradan import eder.
 * Birimler base'in UN/ECE kodlarıdır (C62 adet, KGM kilogram, CT koli …).
 */
import {
  defineCommand,
  defineDecisionPoint,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
} from '@atlas/sdk'

export type ProductTypeDto = 'stockable' | 'consumable' | 'service'
export type TrackingDto = 'none' | 'lot' | 'serial'
export type LifecycleDto = 'draft' | 'active' | 'phase_out' | 'obsolete'
export type BarcodeTypeDto = 'ean13' | 'ean8' | 'upc' | 'code128' | 'internal'
export type AttributeDisplayDto = 'select' | 'color' | 'radio'

export interface CategoryDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly parentId: string | null
  readonly defaultTaxGroupId: string | null
  /** Üst kategorilerle birlikte tam yol (Giyim / Üst giyim). */
  readonly path: string
  readonly productCount: number
  readonly version: number
}

export interface CategoryInput {
  readonly code: string
  readonly name: string
  readonly parentId?: string
  /** Bu kategoride açılan ürünün varsayılan vergi grubu */
  readonly defaultTaxGroupId?: string
}

export interface AttributeValueDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly colorHex: string
  readonly sequence: number
}

export interface AttributeDto {
  readonly id: string
  readonly name: string
  readonly display: AttributeDisplayDto
  readonly sequence: number
  readonly values: readonly AttributeValueDto[]
  readonly version: number
}

export interface AttributeInput {
  readonly name: string
  readonly display?: AttributeDisplayDto
  readonly sequence?: number
  /** Değer listesi; `id` verilen değer güncellenir, listede olmayan (kullanılmayan) değer silinir. */
  readonly values: ReadonlyArray<{
    readonly id?: string
    readonly code: string
    readonly name: string
    readonly colorHex?: string
  }>
}

export interface ProductSummaryDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly type: ProductTypeDto
  readonly categoryId: string | null
  readonly brandId: string | null
  readonly uomCode: string
  readonly lifecycle: LifecycleDto
  readonly variantCount: number
  readonly isActive: boolean
  /** Kapak görseli; yalnızca `PageProducts` doldurur. */
  readonly coverImageId?: string
}

export interface ProductDto extends ProductSummaryDto {
  readonly description: string
  readonly saleUomCode: string
  readonly purchaseUomCode: string
  readonly gtipCode: string
  readonly canBeSold: boolean
  readonly canBePurchased: boolean
  readonly canBeManufactured: boolean
  readonly tracking: TrackingDto
  readonly shelfLifeDays: number | null
  /** kg, ondalık metin */
  readonly weight: string | null
  /** m³, ondalık metin */
  readonly volume: string | null
  readonly dimensions: string
  readonly taxGroupId: string | null
  /** Referans maliyet; `product.cost.read` izni yoksa yanıtta yer almaz (kabul 6). */
  readonly standardCost?: string | null
  readonly version: number
}

export interface ProductInput {
  /** Boşsa UR-{sıra:6} serisinden verilir */
  readonly code?: string
  readonly name: string
  readonly description?: string
  readonly type: ProductTypeDto
  readonly categoryId?: string
  readonly brandId?: string
  readonly uomCode: string
  /** Boşsa stok birimi */
  readonly saleUomCode?: string
  readonly purchaseUomCode?: string
  readonly gtipCode?: string
  readonly canBeSold?: boolean
  readonly canBePurchased?: boolean
  readonly canBeManufactured?: boolean
  readonly tracking?: TrackingDto
  readonly shelfLifeDays?: number
  readonly weight?: string
  readonly volume?: string
  readonly dimensions?: string
  /** Boşsa kategorinin, o da yoksa ürün ayarlarının varsayılan vergi grubu */
  readonly taxGroupId?: string
  /** Referans maliyet (ölçek 4); yalnızca `product.cost.read` izni olan kullanıcı değiştirir */
  readonly standardCost?: string
  readonly isActive?: boolean
  /** Özel alan değerleri (alan kodu → değer; ADR-0010). */
  readonly custom?: Readonly<Record<string, unknown>>
}

export interface BarcodeDto {
  readonly id: string
  readonly variantId: string
  readonly barcode: string
  readonly type: BarcodeTypeDto
  /** Ambalaj barkodunun birimi (boşsa stok birimi) */
  readonly uomCode: string | null
  readonly qty: string
  readonly isPrimary: boolean
}

export interface VariantDto {
  readonly id: string
  readonly templateId: string
  readonly code: string
  readonly name: string
  readonly nameSuffix: string
  readonly valueIds: readonly string[]
  readonly weight: string | null
  readonly barcodePrimary: string | null
  readonly isActive: boolean
  readonly version: number
}

export interface UomConversionDto {
  readonly id: string
  readonly fromUomCode: string
  readonly toUomCode: string
  readonly factor: string
}

export interface TemplateAttributeLineDto {
  readonly attributeId: string
  readonly attributeName: string
  readonly valueIds: readonly string[]
}

export interface ProductDetailDto extends ProductDto {
  readonly attributes: readonly TemplateAttributeLineDto[]
  readonly variants: readonly VariantDto[]
  readonly barcodes: readonly BarcodeDto[]
  readonly conversions: readonly UomConversionDto[]
  /** Stok birimine çevrilebilen birim kodları (satış/alış birimi ve ambalaj barkodu için). */
  readonly convertibleUnits: readonly string[]
}

/** Seçim listeleri için base birimleri. */
export interface ProductUnitDto {
  readonly code: string
  readonly name: string
  readonly symbol: string
  readonly categoryName: string
  readonly convertible: boolean
}

/** Diğer modüllerin kullandığı varyant görünümü (GetProduct, FindProducts). */
export interface ProductInfoDto {
  readonly variantId: string
  readonly templateId: string
  readonly categoryId: string | null
  readonly code: string
  readonly name: string
  readonly type: ProductTypeDto
  readonly uomCode: string
  readonly saleUomCode: string
  readonly purchaseUomCode: string
  readonly tracking: TrackingDto
  readonly weight: string | null
  readonly gtipCode: string
  readonly taxGroupId: string | null
  readonly lifecycle: LifecycleDto
  readonly canBeSold: boolean
  readonly canBePurchased: boolean
  readonly canBeManufactured: boolean
  readonly isActive: boolean
}

// --- Sorgular -------------------------------------------------------------------------------

export const ListProducts = defineQuery<
  { readonly type?: ProductTypeDto; readonly categoryId?: string; readonly brandId?: string; readonly includeInactive?: boolean },
  ProductSummaryDto[]
>('product.list-products.v1')
/** İzin: product.product.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageProducts = defineQuery<
  { readonly type?: ProductTypeDto; readonly categoryId?: string; readonly brandId?: string; readonly includeInactive?: boolean; readonly grid: PageRequest },
  PageResult<ProductSummaryDto>
>('product.page-products.v1')
export const GetProductTemplate = defineQuery<{ readonly id: string }, ProductDetailDto>(
  'product.get-product-template.v1'
)
export const ListVariants = defineQuery<
  { readonly includeInactive?: boolean },
  Array<VariantDto & { readonly type: ProductTypeDto }>
>('product.list-variants.v1')
export const ListCategories = defineQuery<Record<string, never>, CategoryDto[]>('product.list-categories.v1')
/** İzin: product.product.read. Kategoriye bağlanan modüller için. */
export const GetCategory = defineQuery<{ readonly id: string }, CategoryDto>('product.get-category.v1')
export const ListAttributes = defineQuery<Record<string, never>, AttributeDto[]>('product.list-attributes.v1')
export const ListProductUnits = defineQuery<Record<string, never>, ProductUnitDto[]>('product.list-units.v1')
/** Ürün kartının "Ek bilgiler" bölümü. */
export const GetProductCustomFields = defineQuery<
  { readonly id?: string },
  { definitions: CustomFieldDefinition[]; values: CustomFieldValues }
>('product.get-product-custom-fields.v1')

/** Kod, ad, tür, birimler, takip türü, ağırlık (diğer modüller için). */
export const GetProduct = defineQuery<{ readonly variantId: string }, ProductInfoDto>('product.get-product.v1')
/** Lookup: kod, ad veya barkodla başlayan etkin varyantlar; satılabilir/alınabilir filtresi. */
export const FindProducts = defineQuery<
  { readonly search?: string; readonly sellable?: boolean; readonly purchasable?: boolean; readonly limit?: number },
  ProductInfoDto[]
>('product.find-products.v1')
/** Barkoddan varyant ve ambalaj miktarı. */
export const GetProductByBarcode = defineQuery<
  { readonly barcode: string },
  { readonly product: ProductInfoDto; readonly uomCode: string; readonly qty: string }
>('product.get-product-by-barcode.v1')
/** Ürüne özel çevrim dahil birim çevrimi; sonuç hedef birimin ondalık basamağına yuvarlanır. */
export const ConvertProductQuantity = defineQuery<
  { readonly variantId: string; readonly quantity: string; readonly from: string; readonly to: string },
  { readonly quantity: string; readonly unit: string }
>('product.convert-product-quantity.v1')

// --- Komutlar -------------------------------------------------------------------------------

export interface ProductImageDto {
  readonly id: string
  readonly templateId: string
  /** Yüklenen dosyanın adı */
  readonly name: string
}
/** İzin: product.product.read. Ürünün görselleri; ilki kapaktır. */
export const ListProductImages = defineQuery<{ readonly templateId: string }, ProductImageDto[]>('product.list-images.v1')
/** İzin: product.product.read. `thumbnail` küçük resmi (WEBP) okur. */
export const ReadProductImage = defineQuery<
  { readonly id: string; readonly thumbnail?: boolean },
  { readonly name: string; readonly mime: string; readonly data: Uint8Array }
>('product.read-image.v1')
/** İzin: product.product.update. PNG, JPG, WEBP ya da GIF; bir üründe en çok 12 görsel. */
export const AddProductImage = defineCommand<
  { readonly templateId: string; readonly name: string; readonly data: Uint8Array },
  ProductImageDto
>('product.add-image.v1')
/** İzin: product.product.update. Görseli kapak yapar. */
export const MoveProductImageFirst = defineCommand<{ readonly id: string }, void>('product.move-image-first.v1')
/** İzin: product.product.update */
export const RemoveProductImage = defineCommand<{ readonly id: string }, void>('product.remove-image.v1')

export const CreateCategory = defineCommand<CategoryInput, CategoryDto>('product.create-category.v1')
export const UpdateCategory = defineCommand<
  CategoryInput & { readonly id: string; readonly version: number },
  CategoryDto
>('product.update-category.v1')
export const CreateAttribute = defineCommand<AttributeInput, AttributeDto>('product.create-attribute.v1')
export const UpdateAttribute = defineCommand<
  AttributeInput & { readonly id: string; readonly version: number },
  AttributeDto
>('product.update-attribute.v1')
export const CreateProduct = defineCommand<ProductInput, ProductDetailDto>('product.create-product.v1')
export const UpdateProduct = defineCommand<
  ProductInput & { readonly id: string; readonly version: number },
  ProductDetailDto
>('product.update-product.v1')
/** Şablonun kullandığı özellik değerleri (varyant üretiminden önce). */
export const SetProductAttributes = defineCommand<
  { templateId: string; lines: Array<{ attributeId: string; valueIds: string[] }> },
  ProductDetailDto
>('product.set-product-attributes.v1')
/** Seçilen kombinasyonlar için eksik varyantları üretir (iş kuralı 5). */
export const GenerateVariants = defineCommand<
  { templateId: string; combinations: string[][] },
  { created: number; product: ProductDetailDto }
>('product.generate-variants.v1')
export const UpdateVariant = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly code?: string
    readonly weight?: string
    readonly isActive?: boolean
  },
  VariantDto
>('product.update-variant.v1')
export const SaveBarcode = defineCommand<
  {
    readonly variantId: string
    readonly barcode: string
    readonly type: BarcodeTypeDto
    readonly uomCode?: string
    readonly qty?: string
    readonly isPrimary?: boolean
  },
  BarcodeDto
>('product.save-barcode.v1')
export const RemoveBarcode = defineCommand<{ readonly id: string }, void>('product.remove-barcode.v1')
export const SaveUomConversion = defineCommand<
  { readonly templateId: string; readonly fromUomCode: string; readonly toUomCode: string; readonly factor: string },
  UomConversionDto
>('product.save-uom-conversion.v1')
export const RemoveUomConversion = defineCommand<{ readonly id: string }, void>('product.remove-uom-conversion.v1')

// --- Genişleme noktaları --------------------------------------------------------------------

/**
 * Ürünü kalıcı siler. Hareket görmüş ürün silinemez (iş kuralı 5); stok ve belge tutan modüller
 * `ProductDeleteCheck` karar noktasına "hayır" katkısı yapar; o zaman ürün pasife alınmalıdır.
 */
export const DeleteProduct = defineCommand<{ readonly id: string }, void>('product.delete-product.v1')
export const ProductDeleteCheck = defineDecisionPoint<{
  readonly templateId: string
  readonly variantIds: readonly string[]
}>('product.product-delete')

/**
 * Ürün türü veya takip türü değişmeden önce sorulur (iş kuralı 2 ve 4). stock modülü, hareket
 * görmüş ürün için reddeder.
 */
export const ProductTypeChangeCheck = defineDecisionPoint<{
  readonly templateId: string
  readonly variantIds: readonly string[]
  readonly field: 'type' | 'tracking'
}>('product.type-change')
