/** Satın alma parametreleri ve toleranslar (Modül Kitapçığı 15.10), belge ekranı seçenekleri. */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface PurchaseSettingsDto {
  /** Sipariş onaylanınca mal kabul emri açılır (stock kuruluysa) */
  readonly receiptOnConfirm: boolean
  /** Kabul toleransı: sipariş miktarının en çok yüzde kaçı fazla kabul edilebilir */
  readonly receiptTolerance: string
  readonly priceTolerancePercent: string
  readonly priceToleranceAmount: string
  readonly defaultBillPolicy: 'received' | 'ordered'
  readonly reorderTarget: 'requisition' | 'order'
  readonly rfqMinSuppliers: number
  readonly rfqThreshold: string
  readonly requireAwardReason: boolean
  /** Sipariş iletildikten kaç gün sonra tedarikçi teyidi aranır */
  readonly ackDays: number
  readonly version: number
}

export type PurchaseSettingsInput = Partial<Omit<PurchaseSettingsDto, 'version'>> & { readonly version: number }

type Option = { readonly id: string; readonly code: string; readonly name: string }

export interface PurchaseLookupsDto {
  readonly suppliers: readonly Option[]
  readonly variants: readonly Option[]
  readonly currencies: readonly string[]
  readonly paymentTerms: ReadonlyArray<{ readonly id: string; readonly name: string }>
  readonly incoterms: ReadonlyArray<{ readonly code: string; readonly name: string }>
  readonly users: ReadonlyArray<{ readonly id: string; readonly name: string }>
  readonly units: ReadonlyArray<{ readonly code: string; readonly name: string }>
  readonly withholdings: ReadonlyArray<{ readonly code: string; readonly name: string }>
  /** stock kurulu değilse boş */
  readonly warehouses: readonly Option[]
  readonly stockInstalled: boolean
  readonly financeInstalled: boolean
}

/** Tedarikçi kartından gelen belge varsayılanları ve bağlam paneli bilgisi. */
export interface SupplierDefaultsDto {
  readonly supplierId: string
  readonly currencyCode: string
  readonly paymentTermId: string | null
  readonly incoterm: string | null
  readonly riskStatus: 'normal' | 'watch' | 'blocked'
  readonly people: ReadonlyArray<{ readonly id: string; readonly name: string }>
}

/** İzin: purchase.order.read */
export const GetPurchaseSettings = defineQuery<Record<string, never>, PurchaseSettingsDto>('purchase.get-settings.v1')
/** İzin: purchase.settings.manage */
export const UpdatePurchaseSettings = defineCommand<PurchaseSettingsInput, PurchaseSettingsDto>(
  'purchase.update-settings.v1'
)
/** İzin: purchase.order.read */
export const GetPurchaseLookups = defineQuery<Record<string, never>, PurchaseLookupsDto>('purchase.get-lookups.v1')
/** İzin: purchase.requisition.read. Talep ekranı için aynı listeler. */
export const GetRequisitionLookups = defineQuery<Record<string, never>, PurchaseLookupsDto>(
  'purchase.get-requisition-lookups.v1'
)
/** İzin: purchase.order.read */
export const GetSupplierDefaults = defineQuery<{ readonly supplierId: string }, SupplierDefaultsDto>(
  'purchase.get-supplier-defaults.v1'
)
