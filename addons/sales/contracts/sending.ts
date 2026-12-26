/** Teklif ve siparişin PDF çıktısı ve müşteriye e-postayla gönderilmesi. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { QuotationDetailDto, SalesOrderDetailDto } from './documents.ts'

type DocumentRef = { readonly kind: 'quotation' | 'order'; readonly id: string }

export interface DocumentPdfDto {
  readonly filename: string
  readonly data: Uint8Array
}
/** İzin: sales.quotation.read / sales.order.read. */
export const GetDocumentPdf = defineQuery<DocumentRef, DocumentPdfDto>('sales.get-document-pdf.v1')

export interface DocumentEmailDraftDto {
  /** Kurulumda e-posta gönderimi açık mı */
  readonly canSend: boolean
  /** İlgili kişinin, yoksa carinin e-posta adresi */
  readonly recipient: string
  readonly subject: string
  readonly body: string
}
/** İzin: sales.quotation.read / sales.order.read. Gönderim formunun önerilen değerleri. */
export const GetDocumentEmailDraft = defineQuery<DocumentRef, DocumentEmailDraftDto>('sales.get-document-email-draft.v1')

export interface EmailDocumentInput {
  readonly id: string
  readonly version: number
  readonly recipient: string
  readonly subject: string
  readonly body: string
}
/** İzin: sales.quotation.write-message; taslakta ayrıca sales.quotation.send. PDF ekiyle gönderir, taslağı "gönderildi" yapar. */
export const EmailQuotation = defineCommand<EmailDocumentInput, QuotationDetailDto>('sales.email-quotation.v1')
/** İzin: sales.order.write-message. Onaylanmış siparişi PDF ekiyle gönderir. */
export const EmailSalesOrder = defineCommand<EmailDocumentInput, SalesOrderDetailDto>('sales.email-order.v1')
