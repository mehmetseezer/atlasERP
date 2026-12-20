/** Tedarikçi fiyatı ve tedarikçi ürün kodu (Modül Kitapçığı 15.4 purchase_supplier_prices, 15.8). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface SupplierPriceDto {
  readonly id: string
  readonly supplierId: string
  readonly supplierCode: string
  readonly supplierName: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly supplierProductCode: string
  readonly supplierProductName: string
  readonly minQty: string
  readonly unitPrice: string
  readonly currencyCode: string
  readonly leadDays: number | null
  readonly validFrom: string
  readonly validTo: string
  readonly isPreferred: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SupplierPriceInput {
  readonly supplierId: string
  readonly variantId: string
  readonly supplierProductCode?: string
  readonly supplierProductName?: string
  readonly minQty?: string
  readonly unitPrice: string
  readonly currencyCode?: string
  readonly leadDays?: number
  readonly validFrom?: string
  readonly validTo?: string
  readonly isPreferred?: boolean
}

export interface SupplierPriceFilter {
  readonly supplierId?: string
  readonly variantId?: string
}

/** Sipariş satırına önerilen fiyat (iş kuralı 1). `source` boşsa fiyat bulunamadı. */
export interface ResolvedSupplierPriceDto {
  readonly found: boolean
  readonly unitPrice: string
  readonly currencyCode: string
  readonly source: '' | 'supplier_price' | 'agreement' | 'last_purchase'
  readonly supplierProductCode: string
  readonly leadDays: number | null
}

/** İzin: purchase.supplier-price.read */
export const ListSupplierPrices = defineQuery<SupplierPriceFilter, SupplierPriceDto[]>(
  'purchase.list-supplier-prices.v1'
)
/** İzin: purchase.supplier-price.read */
export const GetSupplierPriceRecord = defineQuery<{ readonly id: string }, SupplierPriceDto>(
  'purchase.get-supplier-price-record.v1'
)
/**
 * İzin: purchase.order.read. GetSupplierPrice(supplierId, variantId, qty, date): etkin çerçeve
 * sözleşme → tedarikçi fiyatı → son alış fiyatı sırasıyla belge para birimindeki fiyat.
 */
export const GetSupplierPrice = defineQuery<
  {
    readonly supplierId: string
    readonly variantId: string
    readonly qty: string
    readonly date: string
    readonly currencyCode?: string
  },
  ResolvedSupplierPriceDto
>('purchase.get-supplier-price.v1')
/** İzin: purchase.supplier-price.manage */
export const CreateSupplierPrice = defineCommand<SupplierPriceInput, SupplierPriceDto>(
  'purchase.create-supplier-price.v1'
)
/** İzin: purchase.supplier-price.manage. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateSupplierPrice = defineCommand<
  SupplierPriceInput & { readonly id: string; readonly version: number },
  SupplierPriceDto
>('purchase.update-supplier-price.v1')
/** İzin: purchase.supplier-price.manage */
export const DeleteSupplierPrice = defineCommand<{ readonly id: string }, void>('purchase.delete-supplier-price.v1')
