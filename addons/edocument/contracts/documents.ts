/** Giden e-belge sözleşmeleri (Modül Kitapçığı edocument, "Sözleşmeler"). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { DocumentContentDto } from './content.ts'

export type DocumentKindDto = 'efatura' | 'earsiv' | 'eirsaliye'
export type InvoiceKindDto = Exclude<DocumentKindDto, 'eirsaliye'>
export type InvoiceProfileDto = 'TEMELFATURA' | 'TICARIFATURA'
export type DocumentProfileDto = InvoiceProfileDto | 'EARSIVFATURA' | 'TEMELIRSALIYE'
export type UblInvoiceTypeDto = 'SATIS' | 'IADE' | 'TEVKIFAT' | 'ISTISNA' | 'OZELMATRAH' | 'IHRACKAYITLI'
/** e-İrsaliyede `SEVK` */
export type DocumentTypeDto = UblInvoiceTypeDto | 'SEVK'
export type DocumentStatusDto =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'accepted'
  | 'rejected'
  | 'failed'
  | 'error'
  | 'cancel_requested'
  | 'cancelled'

export type DocumentActionDto = 'send' | 'resend' | 'retry-cancel' | 'confirm-portal'

/**
 * Kaynak belge: finans faturası `{ module: 'finance', type: 'invoice', id }`, perakende satış fişi ya da stok sevki
 * `{ module: 'stock', type: 'transfer', id }`
 */
export interface DocumentSourceDto {
  readonly module: string
  readonly type: string
  readonly id: string
}

export interface EDocumentDto {
  readonly id: string
  readonly kind: DocumentKindDto
  readonly profile: DocumentProfileDto
  readonly invoiceType: DocumentTypeDto
  readonly source: DocumentSourceDto
  /** Finansta fatura türü: `sale` ya da `purchase_return`; finans faturası olmayan perakende satışta `retail`; stokta transferin türü */
  readonly sourceKind: string
  /** Kaynağın numarası; yalnızca e-İrsaliyede (transfer no) */
  readonly sourceNo: string
  readonly documentNo: string
  /** ETTN */
  readonly uuid: string
  readonly partnerId: string
  readonly receiverName: string
  readonly receiverVkn: string
  readonly receiverAlias: string
  readonly issueDate: string
  readonly currencyCode: string
  /** Ödenecek tutar; e-İrsaliyede sıfır */
  readonly total: string
  readonly status: DocumentStatusDto
  /** Hata ya da son durum açıklaması */
  readonly statusDetail: string
  readonly deliveryMethod: 'electronic' | 'paper'
  readonly sentAt: string
  readonly respondedAt: string
  readonly responseReason: string
  readonly retryCount: number
  /** UBL-TR oluşturuldu */
  readonly hasXml: boolean
  /** Belgenin durumunun izin verdiği işlemler; kullanıcı izni ayrıca denetlenir */
  readonly actions: readonly DocumentActionDto[]
  readonly version: number
  readonly createdAt: string
}

export interface EDocumentDetailDto extends EDocumentDto {
  readonly history: ReadonlyArray<{
    readonly at: string
    readonly status: DocumentStatusDto
    readonly code: string
    readonly message: string
  }>
}

export interface EDocumentFilter {
  readonly kind?: DocumentKindDto
  readonly status?: DocumentStatusDto
}

/** Kesinleşmemiş faturadan hangi e-belgenin çıkacağı; fatura panelinde gösterilir. */
export type InvoicePlanDto =
  | { readonly outcome: 'none' }
  /** e-Belge kapsamı dışında: finans serisinden numara alır, gerekçesiyle */
  | { readonly outcome: 'unsupported'; readonly reason: string }
  /** Kesinleştirme engellenir: önce bu eksikler giderilmeli */
  /** `taxpayerToCheck`: mükellef sorgusu bekleyen carinin kimliği */
  | { readonly outcome: 'blocked'; readonly issues: readonly string[]; readonly taxpayerToCheck: string }
  | {
      readonly outcome: 'document'
      readonly kind: InvoiceKindDto
      readonly profile: DocumentProfileDto
      readonly invoiceType: UblInvoiceTypeDto
    }

type Ref = { readonly id: string; readonly version: number }

/** İzin: edocument.document.read */
export const ListEDocuments = defineQuery<EDocumentFilter, EDocumentDto[]>('edocument.list-documents.v1')
export interface EDocumentPageFilter {
  readonly kind: DocumentKindDto
  /** Boşsa bütün durumlar */
  readonly statuses?: readonly DocumentStatusDto[]
  readonly grid: PageRequest
}
export interface EDocumentPageDto extends PageResult<EDocumentDto> {
  /** Bu türde yeniden gönderilebilecek belge sayısı; süzgeçten bağımsız */
  readonly resendable: number
}
/** İzin: edocument.document.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageEDocuments = defineQuery<EDocumentPageFilter, EDocumentPageDto>('edocument.page-documents.v1')
export const GetEDocument = defineQuery<{ readonly id: string }, EDocumentDetailDto>('edocument.get-document.v1')
export const GetEDocumentXml = defineQuery<{ readonly id: string }, { readonly fileName: string; readonly xml: string }>(
  'edocument.get-document-xml.v1'
)
/** Belgenin A4 çıktısı. İzin: edocument.document.read */
export const GetEDocumentPdf = defineQuery<{ readonly id: string }, { readonly fileName: string; readonly data: Uint8Array }>(
  'edocument.get-document-pdf.v1'
)
/** Belgenin okunmuş içeriği: önizleme ve PDF. İzin: edocument.document.read */
export const GetEDocumentContent = defineQuery<{ readonly id: string }, DocumentContentDto>('edocument.get-document-content.v1')
/** Kaynağın e-belgesi yoksa null */
export const GetDocumentStatusBySource = defineQuery<DocumentSourceDto, EDocumentDto | null>(
  'edocument.get-document-status-by-source.v1'
)
export const GetInvoicePlan = defineQuery<{ readonly invoiceId: string; readonly type: string }, InvoicePlanDto>(
  'edocument.get-invoice-plan.v1'
)

/**
 * Tamamlanmış sevke e-İrsaliye düzenler. Sevk doğrulanınca kendiliğinden çalışır; elle yalnızca e-İrsaliye açılmadan
 * ya da serisi yokken tamamlanmış sevk için gerekir. İzin: edocument.document.send
 */
export const IssueDespatch = defineCommand<{ readonly transferId: string }, EDocumentDto>('edocument.issue-despatch.v1')

/** Kuyrukta bekleyen belgeyi gönderir (otomatik gönderim kapalıyken). İzin: edocument.document.send */
export const SendDocument = defineCommand<Ref, EDocumentDetailDto>('edocument.send-document.v1')
/** Hatalı belgeyi güncel bilgilerle, aynı numara ve ETTN ile yeniden kuyruğa alır. İzin: edocument.document.resend */
export const ResendDocument = defineCommand<Ref, EDocumentDetailDto>('edocument.resend-document.v1')
/** Bekleyen ve hatalı bütün belgeleri yeniden kuyruğa alır. İzin: edocument.document.resend */
export const ResendPendingDocuments = defineCommand<Record<string, never>, { readonly queued: number }>(
  'edocument.resend-pending-documents.v1'
)
/**
 * Gönderilmiş e-Fatura'nın GİB portalında iptal edildiğini kaydeder; ardından fatura finansta iptal edilebilir
 * (iş kuralı 10). İzin: edocument.document.cancel
 */
export const ConfirmPortalCancellation = defineCommand<Ref & { readonly reason: string }, EDocumentDetailDto>(
  'edocument.confirm-portal-cancellation.v1'
)
