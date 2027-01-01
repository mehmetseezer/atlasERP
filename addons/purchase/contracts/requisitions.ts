/** Satın alma talebi (Modül Kitapçığı 15.4, 15.5 "Talep", 15.6 iş kuralı 2, 15.8). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export type RequisitionStatusDto =
  'draft' | 'submitted' | 'approved' | 'rejected' | 'in_progress' | 'done' | 'cancelled'
export type RequisitionSourceDto = 'manual' | 'reorder' | 'api'

export interface PurchaseRequisitionLineDto {
  readonly id: string
  readonly sequence: number
  /** Katalog dışı satırda null */
  readonly variantId: string | null
  readonly variantCode: string
  readonly description: string
  readonly qty: string
  readonly uomCode: string
  /** Tahmini birim fiyat (TL); boş olabilir */
  readonly estimatedPrice: string
  readonly suggestedSupplierId: string | null
  readonly suggestedSupplierName: string
  readonly neededBy: string
  /** Siparişe aktarıldıysa */
  readonly orderId: string | null
  readonly orderNo: string
  readonly orderLineId: string | null
  /** open: sırada · rfq: teklif toplanıyor · draft: sipariş hazırlanıyor · ordered · partial · received */
  readonly progress: 'open' | 'rfq' | 'draft' | 'ordered' | 'partial' | 'received'
  /** Sipariş onaylandıysa geçerli teslim günü */
  readonly dueDate: string
}

export interface PurchaseRequisitionDto {
  readonly id: string
  readonly number: string
  readonly status: RequisitionStatusDto
  readonly source: RequisitionSourceDto
  readonly originRef: string
  readonly requestedBy: string | null
  readonly requestedByName: string
  readonly department: string
  readonly costCenterId: string | null
  readonly warehouseId: string | null
  readonly neededBy: string
  readonly reason: string
  /** Tahmini toplam (TL, KDV hariç) */
  readonly estimatedTotal: string
  readonly approvalRequestId: string | null
  readonly decisionNote: string
  readonly submittedAt: string
  readonly approvedAt: string
  readonly lineCount: number
  readonly orderedLineCount: number
  readonly version: number
  readonly createdAt: string
}

export interface PurchaseRequisitionDetailDto extends PurchaseRequisitionDto {
  readonly lines: readonly PurchaseRequisitionLineDto[]
}

export interface PurchaseRequisitionLineInput {
  /** Katalogdaki ürün; yoksa açıklama ve birim zorunlu */
  readonly variantId?: string
  readonly description?: string
  readonly qty: string
  readonly uomCode?: string
  readonly estimatedPrice?: string
  readonly suggestedSupplierId?: string
  readonly neededBy?: string
}

export interface PurchaseRequisitionInput {
  /** Varsayılan manual; diğer modüller ve entegrasyonlar api, ikmal önerisi reorder */
  readonly source?: RequisitionSourceDto
  /** İhtiyacın kökeni (satış siparişi, iş emri, bakım...) */
  readonly originRef?: string
  readonly department?: string
  readonly costCenterId?: string
  readonly warehouseId?: string
  readonly neededBy?: string
  readonly reason?: string
  readonly lines: readonly PurchaseRequisitionLineInput[]
}

export interface PurchaseRequisitionFilter {
  readonly status?: RequisitionStatusDto
  /** true: yalnızca siparişe aktarılmayı bekleyenler (onaylı, kısmen aktarılmış) */
  readonly toOrder?: boolean
  /** true: onay kuralı olmadan gönderilmiş, onaylanmayı bekleyenler */
  readonly awaitingDecision?: boolean
}

export interface ConvertRequisitionInput {
  readonly id: string
  readonly version: number
  /** Aktarılacak satırlar; verilmezse önerilen tedarikçisi olan bütün açık satırlar */
  readonly lines?: ReadonlyArray<{
    readonly lineId: string
    readonly supplierId?: string
    /** Katalog dışı satır için ürün seçimi */
    readonly variantId?: string
  }>
}

export interface ConvertRequisitionResult {
  readonly orders: ReadonlyArray<{ readonly id: string; readonly number: string; readonly supplierId: string }>
  readonly requisition: PurchaseRequisitionDetailDto
}

type Ref = { readonly id: string; readonly version: number }

/** İzin: purchase.requisition.read (kayıt kuralı "kendi talepleri": read-all yoksa yalnızca kendi talepleri) */
export const ListPurchaseRequisitions = defineQuery<PurchaseRequisitionFilter, PurchaseRequisitionDto[]>(
  'purchase.list-requisitions.v1'
)
/** İzin: purchase.requisition.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePurchaseRequisitions = defineQuery<PurchaseRequisitionFilter & { readonly grid: PageRequest }, PageResult<PurchaseRequisitionDto>>(
  'purchase.page-requisitions.v1'
)
/** İzin: purchase.requisition.read */
export const GetPurchaseRequisition = defineQuery<{ readonly id: string }, PurchaseRequisitionDetailDto>(
  'purchase.get-requisition.v1'
)
/**
 * İzin: purchase.requisition.create. purchase'a bağımlı modüller ve dış entegrasyonlar da kullanır
 * (source: api); talep taslak açılır.
 */
export const CreatePurchaseRequisition = defineCommand<PurchaseRequisitionInput, PurchaseRequisitionDetailDto>(
  'purchase.create-requisition.v1'
)
/** İzin: purchase.requisition.update. Taslak veya reddedilmiş talep; reddedilmiş talep taslağa döner. */
export const UpdatePurchaseRequisition = defineCommand<PurchaseRequisitionInput & Ref, PurchaseRequisitionDetailDto>(
  'purchase.update-requisition.v1'
)
/**
 * İzin: purchase.requisition.submit. Onay kuralı varsa base onay motoruna düşer; yoksa gönderenin
 * purchase.requisition.approve izni varsa doğrudan onaylanır, değilse onaylayıcıyı bekler.
 */
export const SubmitPurchaseRequisition = defineCommand<Ref, PurchaseRequisitionDetailDto>(
  'purchase.submit-requisition.v1'
)
/** İzin: purchase.requisition.approve. Onay kuralı olmadan gönderilmiş talep. */
export const ApprovePurchaseRequisition = defineCommand<Ref & { readonly note?: string }, PurchaseRequisitionDetailDto>(
  'purchase.approve-requisition.v1'
)
/** İzin: purchase.requisition.approve. Onay kuralı olmadan gönderilmiş talep; gerekçe zorunlu. */
export const RejectPurchaseRequisition = defineCommand<Ref & { readonly note: string }, PurchaseRequisitionDetailDto>(
  'purchase.reject-requisition.v1'
)
/** İzin: purchase.requisition.update. Siparişe aktarılmış satırı olan talep iptal edilemez. */
export const CancelPurchaseRequisition = defineCommand<Ref, PurchaseRequisitionDetailDto>(
  'purchase.cancel-requisition.v1'
)
/** İzin: purchase.requisition.update. Taslak veya iptal edilmiş talep. */
export const DeletePurchaseRequisition = defineCommand<{ readonly id: string }, void>('purchase.delete-requisition.v1')
/**
 * İzin: purchase.order.create. Onaylı talebin açık satırları tedarikçiye göre gruplanıp taslak
 * siparişlere aktarılır; satır `requisition_line_id` ile bağlanır.
 */
export const ConvertPurchaseRequisition = defineCommand<ConvertRequisitionInput, ConvertRequisitionResult>(
  'purchase.convert-requisition.v1'
)
