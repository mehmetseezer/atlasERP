/** Çerçeve sözleşme ve ikmal önerileri (Modül Kitapçığı 15.4, 15.6 iş kuralları 1, 7, 10). */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type AgreementTypeDto = 'price' | 'quantity'
/** expired: etkin ama geçerlilik bitişi geçmiş (hesaplanır) */
export type AgreementStatusDto = 'draft' | 'active' | 'expired' | 'cancelled'

export interface AgreementLineDto {
  readonly id: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly unitPrice: string
  /** Miktar sözleşmesinde taahhüt; fiyat sözleşmesinde 0 */
  readonly qtyCommitted: string
  /** Onaylı siparişlerle çekilen miktar */
  readonly qtyOrdered: string
  /** Taahhüdün kullanım oranı (%), taahhüt yoksa boş */
  readonly usagePercent: string
}

export interface AgreementDto {
  readonly id: string
  readonly number: string
  readonly supplierId: string
  readonly supplierName: string
  readonly type: AgreementTypeDto
  readonly validFrom: string
  readonly validTo: string
  readonly currencyCode: string
  readonly status: AgreementStatusDto
  readonly notes: string
  /** Bitişe kalan gün (etkin sözleşmede) */
  readonly daysLeft: number | null
  readonly version: number
  readonly createdAt: string
}

export interface AgreementDetailDto extends AgreementDto {
  readonly lines: readonly AgreementLineDto[]
}

export interface AgreementInput {
  readonly supplierId: string
  readonly type: AgreementTypeDto
  readonly validFrom: string
  readonly validTo: string
  readonly currencyCode?: string
  readonly notes?: string
  readonly lines: ReadonlyArray<{
    readonly variantId: string
    readonly unitPrice: string
    readonly qtyCommitted?: string
  }>
}

type Ref = { readonly id: string; readonly version: number }

/** İzin: purchase.agreement.read */
export const ListAgreements = defineQuery<
  { readonly supplierId?: string; readonly status?: AgreementStatusDto },
  AgreementDto[]
>('purchase.list-agreements.v1')
/** İzin: purchase.agreement.read */
export const GetAgreement = defineQuery<{ readonly id: string }, AgreementDetailDto>('purchase.get-agreement.v1')
/** İzin: purchase.agreement.manage */
export const CreateAgreement = defineCommand<AgreementInput, AgreementDetailDto>('purchase.create-agreement.v1')
/** İzin: purchase.agreement.manage (yalnızca taslak) */
export const UpdateAgreement = defineCommand<AgreementInput & Ref, AgreementDetailDto>('purchase.update-agreement.v1')
/** İzin: purchase.agreement.manage. Taslak → etkin; aynı tedarikçinin aynı dönemde etkin ikinci sözleşmesi olamaz. */
export const ActivateAgreement = defineCommand<Ref, AgreementDetailDto>('purchase.activate-agreement.v1')
/** İzin: purchase.agreement.manage */
export const CancelAgreement = defineCommand<Ref, AgreementDetailDto>('purchase.cancel-agreement.v1')
/** İzin: purchase.agreement.manage. Taslak veya iptal edilmiş sözleşme silinir. */
export const DeleteAgreement = defineCommand<{ readonly id: string }, void>('purchase.delete-agreement.v1')
/**
 * İzin: purchase.order.create. Etkin sözleşmeden taslak sipariş çeker (sözleşme fiyatıyla); süresi
 * dolmuş sözleşmeden sipariş çekilemez, taahhüt aşılırsa uyarı verilir.
 */
export const CreateOrderFromAgreement = defineCommand<
  { readonly agreementId: string; readonly lines: ReadonlyArray<{ readonly variantId: string; readonly qty: string }> },
  { readonly orderId: string; readonly orderNo: string; readonly warnings: readonly string[] }
>('purchase.create-order-from-agreement.v1')

// --- İkmal önerileri ---------------------------------------------------------------------------

export interface ReorderSuggestionDto {
  readonly id: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly warehouseId: string
  readonly qty: string
  readonly originRef: string
  readonly status: 'open' | 'done' | 'dismissed'
  readonly targetType: 'requisition' | 'order'
  readonly targetId: string
  readonly targetNo: string
  readonly timesSuggested: number
  readonly updatedAt: string
}

/** İzin: purchase.requisition.read */
export const ListReorderSuggestions = defineQuery<
  { readonly status?: 'open' | 'done' | 'dismissed' },
  ReorderSuggestionDto[]
>('purchase.list-reorder-suggestions.v1')
/** İzin: purchase.requisition.update. Açık öneri yok sayılır; bağlı taslak belge silinmez. */
export const DismissReorderSuggestion = defineCommand<{ readonly id: string }, void>(
  'purchase.dismiss-reorder-suggestion.v1'
)
