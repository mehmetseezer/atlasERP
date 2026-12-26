/** Mal kabul ve fatura hareketleri, satın alma iadesi (Modül Kitapçığı 15.4, 15.6 iş kuralları 4, 5, 8). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kaynak belge × sipariş satırı: mal kabul (stock veya elle) ya da satıcı faturası. */
export interface PurchaseMoveDto {
  readonly id: string
  readonly kind: 'receipt' | 'bill'
  readonly lineId: string
  readonly sourceType: string
  readonly sourceNo: string
  readonly qty: string
  readonly unitPrice: string
  readonly cancelled: boolean
  readonly at: string
}

export interface ManualReceiptInput {
  readonly id: string
  readonly version: number
  /** Kabul tarihi; boşsa bugün */
  readonly date?: string
  /** Belge no (irsaliye); boşsa sipariş numarası ve sıra */
  readonly documentNo?: string
  readonly lines: ReadonlyArray<{ readonly lineId: string; readonly qty: string }>
}

export type PurchaseReturnStatusDto = 'draft' | 'confirmed' | 'cancelled'

export interface PurchaseReturnLineDto {
  readonly id: string
  readonly orderLineId: string
  readonly variantId: string
  readonly variantCode: string
  readonly description: string
  readonly qty: string
  readonly uomCode: string
  /** Bu iade dışında iade edilebilecek en çok miktar (kabul − diğer onaylı iadeler) */
  readonly returnable: string
}

export interface PurchaseReturnDto {
  readonly id: string
  readonly number: string
  readonly orderId: string
  readonly orderNo: string
  readonly supplierId: string
  readonly supplierName: string
  readonly returnDate: string
  readonly reason: string
  readonly status: PurchaseReturnStatusDto
  readonly transferNo: string
  /** Mal deponun karantinasından çıkar */
  readonly fromQuarantine: boolean
  readonly confirmedAt: string
  readonly version: number
  readonly createdAt: string
}

export interface PurchaseReturnDetailDto extends PurchaseReturnDto {
  readonly lines: readonly PurchaseReturnLineDto[]
}

/** Onaylı iadenin iade faturaları (finance kuruluysa). */
export interface PurchaseReturnBillingDto {
  /** Yeni taslak açılabilir: izin var, faturası kesinleşmiş iade miktarı var, açık taslak yok */
  readonly canInvoice: boolean
  /** Bu iadeden açılmış iade faturaları (iptal dahil) */
  readonly invoices: ReadonlyArray<{
    readonly id: string
    /** Taslakta boş */
    readonly number: string
    readonly status: 'draft' | 'pending_approval' | 'posted' | 'cancelled'
    readonly invoiceDate: string
  }>
}

export interface PurchaseReturnInput {
  readonly orderId: string
  readonly returnDate?: string
  readonly reason?: string
  /** Kalitede reddedilip karantinada bekleyen mal iade edilir (stock kuruluysa) */
  readonly fromQuarantine?: boolean
  readonly lines: ReadonlyArray<{ readonly orderLineId: string; readonly qty: string }>
}

/** İzin: purchase.order.receive. stock kurulu değilken onaylı siparişe elle mal kabulü işler. */
export const RecordManualReceipt = defineCommand<ManualReceiptInput, void>('purchase.record-manual-receipt.v1')

/**
 * İzin: purchase.order.receive. Onaylı siparişin gelmeyen miktarı için stokta mal kabul emri açar: ayar emri onayda
 * açmıyorsa ya da emir stokta iptal edildiyse. Açık emir varsa yenisi açılmaz, onun numarası döner.
 */
export const RequestOrderReceipt = defineCommand<
  { readonly id: string; readonly version: number },
  { readonly transferNo: string }
>('purchase.request-order-receipt.v1')

/** İzin: purchase.return.read */
export const ListPurchaseReturns = defineQuery<
  { readonly orderId?: string; readonly status?: string },
  PurchaseReturnDto[]
>('purchase.list-returns.v1')
/** İzin: purchase.return.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePurchaseReturns = defineQuery<{ readonly grid: PageRequest }, PageResult<PurchaseReturnDto>>('purchase.page-returns.v1')
/** İzin: purchase.return.read */
export const GetPurchaseReturn = defineQuery<{ readonly id: string }, PurchaseReturnDetailDto>('purchase.get-return.v1')
/** İzin: purchase.return.create. İade, kabul edilmiş miktar kadar yapılabilir (iş kuralı 8). */
export const CreatePurchaseReturn = defineCommand<PurchaseReturnInput, PurchaseReturnDetailDto>(
  'purchase.create-return.v1'
)
/** İzin: purchase.return.create (yalnızca taslak) */
export const UpdatePurchaseReturn = defineCommand<
  Omit<PurchaseReturnInput, 'orderId'> & { readonly id: string; readonly version: number },
  PurchaseReturnDetailDto
>('purchase.update-return.v1')
/** İzin: purchase.return.create. stock kuruluysa tedarikçiye sevk emri açılır. */
export const ConfirmPurchaseReturn = defineCommand<
  { readonly id: string; readonly version: number },
  PurchaseReturnDetailDto
>('purchase.confirm-return.v1')
/** İzin: purchase.return.create. Taslak iade iptal edilir. */
export const CancelPurchaseReturn = defineCommand<
  { readonly id: string; readonly version: number },
  PurchaseReturnDetailDto
>('purchase.cancel-return.v1')
/** İzin: purchase.return.create. Taslak veya iptal edilmiş iade silinir. */
/** İzin: purchase.return.read. "İade faturası aç" düğmesinin durumu ve açılmış iade faturaları. */
export const GetPurchaseReturnBilling = defineQuery<{ readonly id: string }, PurchaseReturnBillingDto>(
  'purchase.get-return-billing.v1'
)
/**
 * Onaylı iadeden alış iade faturası taslağı (iş kuralı 8); sipariş birden çok faturaya bölünmüşse
 * fatura başına bir taslak. İzin: purchase.return.read ve finance.vendor-bill.read, finance.vendor-bill.create
 */
export const BillPurchaseReturn = defineCommand<
  { readonly id: string },
  { readonly invoiceIds: readonly string[]; readonly created: boolean }
>('purchase.bill-return.v1')
export const DeletePurchaseReturn = defineCommand<{ readonly id: string }, void>('purchase.delete-return.v1')
