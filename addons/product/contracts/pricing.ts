/**
 * Vergi grubu, satış fiyat listeleri, yaşam döngüsü, ayarlar, çalışma alanı ve aktarma
 * (Modül Kitapçığı product, ikinci dilim).
 */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { LifecycleDto, ProductTypeDto } from './products.ts'

export type OtvListDto = '' | 'I' | 'II' | 'III' | 'IV'

export interface TaxGroupDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly saleTaxIds: readonly string[]
  readonly purchaseTaxIds: readonly string[]
  readonly otvList: OtvListDto
  readonly withholdingCode: string
  readonly isActive: boolean
  readonly productCount: number
  readonly version: number
}

export interface TaxGroupInput {
  readonly code: string
  readonly name: string
  readonly saleTaxIds: readonly string[]
  readonly purchaseTaxIds: readonly string[]
  readonly otvList?: OtvListDto
  readonly withholdingCode?: string
  readonly isActive?: boolean
}

export type AppliesToDto = 'all' | 'category' | 'template' | 'variant'

export interface PricelistDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly currencyCode: string
  readonly validFrom: string
  readonly validTo: string
  readonly includesTax: boolean
  /** Küçük sayı önce bakılır */
  readonly priority: number
  readonly isDefault: boolean
  readonly isActive: boolean
  readonly itemCount: number
  readonly version: number
}

export interface PricelistInput {
  readonly code: string
  readonly name: string
  readonly currencyCode: string
  readonly validFrom?: string
  readonly validTo?: string
  readonly includesTax?: boolean
  readonly priority?: number
  readonly isDefault?: boolean
  readonly isActive?: boolean
}

/** Fiyatın kaynağı: girilen fiyat, başka bir satış listesinin fiyatı ya da ürünün standart maliyeti */
export type PriceBasisDto = 'fixed' | 'list' | 'cost'

export interface PricelistItemDto {
  readonly id: string
  readonly pricelistId: string
  readonly appliesTo: AppliesToDto
  readonly targetId: string | null
  /** Hedefin okunur adı (kategori yolu, ürün ya da varyant kodu) */
  readonly targetLabel: string
  readonly minQty: string
  readonly uomCode: string | null
  /** Girilen fiyat; formüllü satırda boş */
  readonly price: string
  readonly basis: PriceBasisDto
  readonly basePricelistId: string | null
  /** Formülün okunur hâli ("Toptan − %10"); maliyeti göremeyen kullanıcıya maliyet yüzdesi yazılmaz */
  readonly formula: string
  readonly validFrom: string
  readonly validTo: string
}

export interface PricelistItemInput {
  readonly pricelistId: string
  readonly id?: string
  readonly appliesTo: AppliesToDto
  readonly targetId?: string
  readonly minQty?: string
  readonly uomCode?: string
  /** Sabit fiyatta zorunlu */
  readonly price?: string
  readonly basis?: PriceBasisDto
  /** `basis` 'list' ise: fiyatı alınan satış listesi (para birimi aynı olmalı) */
  readonly basePricelistId?: string
  /** Formülde kaynağa eklenen yüzde; indirim için eksi */
  readonly percent?: string
  /** Fiyatın yuvarlanacağı adım (0.01 … 10); boşsa 4 ondalık */
  readonly roundTo?: string
  readonly validFrom?: string
  readonly validTo?: string
}

export interface PricelistDetailDto extends PricelistDto {
  readonly items: readonly PricelistItemDto[]
}

export interface ResolvedPriceDto {
  readonly found: boolean
  /** Birim fiyat (istenen birim için, ölçek 4) */
  readonly price: string
  readonly currencyCode: string
  readonly includesTax: boolean
  readonly pricelistId: string | null
  readonly itemId: string | null
  readonly uomCode: string
  /**
   * Satır tutarı (miktar × fiyat), KDV ayrıştırılmış; KDV dahil listede KDV hariç tutara satır
   * bazında geri çevrilir ve 2 basamağa satır bazında yuvarlanır (iş kuralı 7).
   */
  readonly line: { readonly net: string; readonly tax: string; readonly gross: string; readonly taxRate: string }
}

export interface SellableDto {
  readonly sellable: boolean
  readonly reason: string
  readonly saleUomCode: string
  readonly taxGroupId: string | null
  readonly saleTaxIds: readonly string[]
  /** Vergi grubundaki GİB tevkifat kodu (belirlenmiş alıcıya satışta uygulanır); yoksa boş */
  readonly withholdingCode: string
}

export interface PurchasableDto {
  readonly purchasable: boolean
  readonly reason: string
  readonly purchaseUomCode: string
  readonly taxGroupId: string | null
  readonly purchaseTaxIds: readonly string[]
}

export interface ProductSettingsDto {
  readonly variantCodePattern: string
  readonly defaultTaxGroupId: string | null
  readonly defaultUomCode: string
  readonly internalBarcodePrefix: string
  readonly phaseOutPurchase: 'allow' | 'block'
  readonly priceNotifyUserIds: readonly string[]
  readonly obsoleteNotifyUserIds: readonly string[]
  readonly version: number
}

export interface ProductSettingsInput {
  readonly version: number
  readonly variantCodePattern: string
  readonly defaultTaxGroupId?: string
  readonly defaultUomCode: string
  readonly internalBarcodePrefix: string
  readonly phaseOutPurchase: 'allow' | 'block'
  readonly priceNotifyUserIds: readonly string[]
  readonly obsoleteNotifyUserIds: readonly string[]
}

export interface WorkspaceProductDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly type: ProductTypeDto
  readonly lifecycle: LifecycleDto
  readonly createdAt: string
  /** Eksik bilgi listesinde: eksik alanlar */
  readonly missing: readonly string[]
}

export interface ProductWorkspaceDto {
  readonly counts: {
    readonly active: number
    readonly draft: number
    readonly missing: number
    readonly unpriced: number
    readonly newThisMonth: number
  }
  readonly draft: readonly WorkspaceProductDto[]
  readonly missing: readonly WorkspaceProductDto[]
  readonly unpriced: readonly WorkspaceProductDto[]
  readonly recent: readonly WorkspaceProductDto[]
}

export interface ProductExportDto {
  readonly columns: ReadonlyArray<{ readonly key: string; readonly label: string }>
  readonly rows: ReadonlyArray<Readonly<Record<string, string>>>
}
export type ProductImportRow = Readonly<Record<string, string>>
export interface ProductImportResultDto {
  readonly created: number
  readonly updated: number
  readonly unchanged: number
  readonly errors: ReadonlyArray<{ readonly row: number; readonly field: string; readonly message: string }>
}

// --- Sorgular -------------------------------------------------------------------------------

export const ListTaxGroups = defineQuery<{ readonly includeInactive?: boolean }, TaxGroupDto[]>(
  'product.list-tax-groups.v1'
)
/** Vergi grubu formu için base vergileri (satış/alış yönüyle). */
export const ListProductTaxes = defineQuery<
  Record<string, never>,
  Array<{ id: string; name: string; type: string; scope: string; rateText: string }>
>('product.list-taxes.v1')
export const ListPricelists = defineQuery<{ readonly includeInactive?: boolean }, PricelistDto[]>(
  'product.list-pricelists.v1'
)
/** Fiyat listesi formu için para birimi kodları (base). */
export const ListPriceCurrencies = defineQuery<Record<string, never>, string[]>('product.list-price-currencies.v1')
export const GetPricelist = defineQuery<{ readonly id: string }, PricelistDetailDto>('product.get-pricelist.v1')
/** Ürün kartının Satış bölümü: ürünü (şablon ya da varyantları) hedefleyen fiyat satırları. */
export const ListProductPrices = defineQuery<
  { readonly templateId: string },
  Array<
    PricelistItemDto & { readonly pricelistName: string; readonly currencyCode: string; readonly includesTax: boolean }
  >
>('product.list-product-prices.v1')
/**
 * Fiyat bulma (iş kuralı 6): varyant > şablon > kategori (yakından uzağa) > tümü; aynı seviyede
 * en yüksek `min_qty` ≤ miktar; tarih aralığına uyan satır; listeler önceliğe göre; bulunamazsa
 * varsayılan liste.
 */
export const ResolvePrice = defineQuery<
  {
    readonly variantId: string
    readonly qty: string
    readonly uom?: string
    readonly date: string
    readonly pricelistId?: string
    readonly currency?: string
  },
  ResolvedPriceDto
>('product.resolve-price.v1')
export interface SaleCatalogItemDto {
  readonly variantId: string
  readonly code: string
  readonly name: string
  readonly category: string
  readonly tracking: 'none' | 'lot' | 'serial'
  readonly saleUomCode: string
  /** Satış ve barkod birimlerinde bir birimin fiyatı (ölçek 4) */
  readonly prices: ReadonlyArray<{ readonly uomCode: string; readonly price: string }>
  readonly includesTax: boolean
  readonly currencyCode: string
  readonly saleTaxIds: readonly string[]
  readonly barcodes: ReadonlyArray<{ readonly barcode: string; readonly uomCode: string; readonly qty: string }>
}
/** İzin: product.product.read. Fiyat listesinde fiyatı olan satılabilir ürünler (mağaza kasasının kataloğu). */
export const ListSaleCatalog = defineQuery<{ readonly pricelistId: string; readonly date: string }, SaleCatalogItemDto[]>(
  'product.list-sale-catalog.v1'
)
export const GetSellable = defineQuery<{ readonly variantId: string; readonly date?: string }, SellableDto>(
  'product.get-sellable.v1'
)
export const GetPurchasable = defineQuery<{ readonly variantId: string }, PurchasableDto>('product.get-purchasable.v1')
export const GetProductSettings = defineQuery<Record<string, never>, ProductSettingsDto>('product.get-settings.v1')
export const GetProductWorkspace = defineQuery<Record<string, never>, ProductWorkspaceDto>('product.get-workspace.v1')
export const ExportProducts = defineQuery<{ readonly includeInactive?: boolean }, ProductExportDto>(
  'product.export-products.v1'
)
/** Ayarlardaki bildirim alıcıları için kullanıcı listesi. */
export const ListProductUsers = defineQuery<Record<string, never>, Array<{ id: string; name: string }>>(
  'product.list-users.v1'
)

// --- Komutlar -------------------------------------------------------------------------------

export const CreateTaxGroup = defineCommand<TaxGroupInput, TaxGroupDto>('product.create-tax-group.v1')
export const UpdateTaxGroup = defineCommand<
  TaxGroupInput & { readonly id: string; readonly version: number },
  TaxGroupDto
>('product.update-tax-group.v1')
export const CreatePricelist = defineCommand<PricelistInput, PricelistDto>('product.create-pricelist.v1')
export const UpdatePricelist = defineCommand<
  PricelistInput & { readonly id: string; readonly version: number },
  PricelistDto
>('product.update-pricelist.v1')
export const SavePricelistItem = defineCommand<PricelistItemInput, PricelistItemDto>('product.save-pricelist-item.v1')
export const RemovePricelistItem = defineCommand<{ readonly id: string }, void>('product.remove-pricelist-item.v1')
/** draft → active → phase_out → obsolete; phase_out → active geri alınabilir. */
export interface PriceUpdateInput {
  readonly pricelistId: string
  /** Verilirse yalnızca bu kategori ve alt kategorileri */
  readonly categoryId?: string
  readonly brandId?: string
  readonly mode: 'percent' | 'amount'
  /** Yüzde ya da tutar; indirim için eksi */
  readonly value: string
  readonly roundTo: string
  /** Verilirse yeni fiyat bu tarihte başlar, eski fiyat bir gün önce biter; boşsa fiyat yerinde değişir */
  readonly validFrom?: string
  /** Önizlemenin döndürdüğü damga; liste arada değiştiyse uygulama durur */
  readonly stamp?: string
}

export interface PriceUpdatePreviewDto {
  readonly currencyCode: string
  readonly rows: ReadonlyArray<{
    readonly itemId: string
    readonly targetLabel: string
    readonly minQty: string
    readonly uomCode: string | null
    readonly oldPrice: string
    readonly newPrice: string
    readonly validFrom: string
    readonly validTo: string
  }>
  /** Kapsamdaki formüllü satırlar; fiyatları kaynağından gelir, değiştirilmez */
  readonly formulaCount: number
  /** Fiyatı sıfırın altına düşen satırlar; varken uygulanmaz */
  readonly negative: readonly string[]
  readonly stamp: string
}
/** İzin: product.pricelist.manage. Toplu fiyat güncellemenin sonucu; hiçbir şey yazmaz. */
export const PreviewPriceUpdate = defineQuery<PriceUpdateInput, PriceUpdatePreviewDto>('product.preview-price-update.v1')
/** İzin: product.pricelist.manage */
export const ApplyPriceUpdate = defineCommand<PriceUpdateInput, { readonly updated: number }>('product.apply-price-update.v1')

export const ChangeLifecycle = defineCommand<
  { readonly id: string; readonly version: number; readonly to: LifecycleDto },
  { readonly lifecycle: LifecycleDto; readonly version: number }
>('product.change-lifecycle.v1')
/** İç barkod üretir: önek + sıra + EAN-13 kontrol hanesi. */
export const GenerateInternalBarcode = defineCommand<{ readonly variantId: string }, { readonly barcode: string }>(
  'product.generate-internal-barcode.v1'
)
export const UpdateProductSettings = defineCommand<ProductSettingsInput, ProductSettingsDto>(
  'product.update-settings.v1'
)
export const ImportProducts = defineCommand<
  { readonly rows: readonly ProductImportRow[]; readonly dryRun?: boolean },
  ProductImportResultDto
>('product.import-products.v1')
