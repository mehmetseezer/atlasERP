/** Sipariş ve teklif isteğinin PDF çıktısı ve tedarikçiye e-postayla gönderilmesi. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { PurchaseOrderDetailDto } from './orders.ts'
import type { RfqDetailDto } from './rfqs.ts'

export interface PurchasePdfDto {
  readonly filename: string
  readonly data: Uint8Array
}
/** İzin: purchase.order.read */
export const GetPurchaseOrderPdf = defineQuery<{ readonly id: string }, PurchasePdfDto>('purchase.get-order-pdf.v1')
/** İzin: purchase.rfq.read. Çıktı tek tedarikçiye yazılır; öbür tedarikçilerin adı geçmez. */
export const GetRfqPdf = defineQuery<{ readonly id: string; readonly supplierId: string }, PurchasePdfDto>('purchase.get-rfq-pdf.v1')

export interface PurchaseOrderEmailDraftDto {
  /** Kurulumda e-posta gönderimi açık mı */
  readonly canSend: boolean
  /** İlgili kişinin, yoksa carinin e-posta adresi */
  readonly recipient: string
  readonly subject: string
  readonly body: string
}
/** İzin: purchase.order.read */
export const GetPurchaseOrderEmailDraft = defineQuery<{ readonly id: string }, PurchaseOrderEmailDraftDto>('purchase.get-order-email-draft.v1')

export interface RfqEmailDraftDto {
  readonly canSend: boolean
  readonly subject: string
  readonly body: string
  readonly suppliers: ReadonlyArray<{
    readonly supplierId: string
    readonly name: string
    readonly email: string
    /** E-posta daha önce gitti */
    readonly mailed: boolean
    readonly hasBid: boolean
  }>
}
/** İzin: purchase.rfq.read */
export const GetRfqEmailDraft = defineQuery<{ readonly id: string }, RfqEmailDraftDto>('purchase.get-rfq-email-draft.v1')

/** İzin: purchase.order.write-message. Onaylı siparişi PDF ekiyle gönderir ve iletildi sayar. */
export const EmailPurchaseOrder = defineCommand<
  { readonly id: string; readonly version: number; readonly recipient: string; readonly subject: string; readonly body: string },
  PurchaseOrderDetailDto
>('purchase.email-order.v1')
/** İzin: purchase.rfq.write-message. Her tedarikçiye kendi iletisi ve PDF'i gider; taslak gönderildi olur (purchase.rfq.create). */
export const EmailRfq = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly subject: string
    readonly body: string
    readonly recipients: ReadonlyArray<{ readonly supplierId: string; readonly email: string }>
  },
  RfqDetailDto
>('purchase.email-rfq.v1')
