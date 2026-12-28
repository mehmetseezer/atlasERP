/** Gelen e-belge sözleşmeleri (Modül Kitapçığı edocument, "Gelen kutusu"). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { DocumentContentDto } from './content.ts'

export type InboxKindDto = 'efatura' | 'eirsaliye'
/** `ignored`: kullanıcı işlem gerekmediğini işaretledi */
export type InboxStatusDto = 'new' | 'converted' | 'ignored'
/**
 * Yanıtın durumu; yanıt istemeyen belgede (temel fatura) boş. `expired`: süre içinde yanıt verilmedi, belge kabul
 * edilmiş sayıldı.
 */
export type InboxResponseStateDto = '' | 'waiting' | 'queued' | 'sent' | 'failed' | 'expired'

export interface InboxDocumentDto {
  readonly id: string
  readonly kind: InboxKindDto
  readonly documentNo: string
  /** ETTN */
  readonly uuid: string
  readonly profile: string
  /** GİB fatura ya da irsaliye tipi: SATIS, IADE, SEVK… */
  readonly documentType: string
  readonly senderVkn: string
  readonly senderName: string
  readonly issueDate: string
  readonly currencyCode: string
  /** Ödenecek tutar; irsaliyede sıfır */
  readonly total: string
  readonly status: InboxStatusDto
  readonly response: '' | 'accepted' | 'rejected'
  readonly responseState: InboxResponseStateDto
  readonly responseReason: string
  readonly responseError: string
  /** Yanıt verilebilecek son gün */
  readonly responseDeadline: string
  /** Yanıt süresinin bitmesine kalan gün; yanıt beklemiyorsa null */
  readonly daysLeft: number | null
  readonly respondedAt: string
  /** Oluşan ya da bağlanan alış faturası veya mal kabul; silinmiş ya da iptal edilmişse null */
  readonly target: { readonly type: 'bill' | 'receipt'; readonly id: string; readonly number: string } | null
  readonly receivedAt: string
  readonly version: number
  readonly createdAt: string
}
export interface InboxDetailDto extends InboxDocumentDto {
  readonly content: DocumentContentDto
  /** İrsaliye yanıtında bildirilen satır miktarları */
  readonly responseLines: readonly InboxResponseLineDto[]
  readonly canRespond: boolean
  readonly canConvert: boolean
}
export interface InboxResponseLineDto {
  /** Belgedeki satır no */
  readonly lineNo: string
  readonly received: string
  readonly rejected: string
}

export interface InboxPageFilter {
  readonly kind: InboxKindDto
  readonly view?: 'todo' | 'waiting' | 'converted' | 'rejected' | 'ignored'
  readonly grid: PageRequest
}
export interface InboxPageDto extends PageResult<InboxDocumentDto> {
  /** Son alma; hiç alınmadıysa boş */
  readonly syncedAt: string
  readonly syncError: string
}
/** İzin: edocument.inbox.read */
export const PageInbox = defineQuery<InboxPageFilter, InboxPageDto>('edocument.page-inbox.v1')
export const GetInboxDocument = defineQuery<{ readonly id: string }, InboxDetailDto>('edocument.get-inbox-document.v1')
export const GetInboxXml = defineQuery<{ readonly id: string }, { readonly fileName: string; readonly xml: string }>(
  'edocument.get-inbox-xml.v1'
)
/** Belgenin A4 çıktısı */
export const GetInboxPdf = defineQuery<{ readonly id: string }, { readonly fileName: string; readonly data: Uint8Array }>(
  'edocument.get-inbox-pdf.v1'
)
export interface InboxSummaryDto {
  /** Dönüştürülmemiş ve yok sayılmamış */
  readonly todo: Readonly<Record<InboxKindDto, number>>
  readonly waiting: Readonly<Record<InboxKindDto, number>>
  /** Yanıt süresi iki gün içinde dolacak */
  readonly urgent: number
  /** İletilemeyen yanıt */
  readonly failed: number
}
/** Çalışma alanı ve ana sayfa sayıları. İzin: edocument.inbox.read */
export const GetInboxSummary = defineQuery<Record<string, never>, InboxSummaryDto>('edocument.get-inbox-summary.v1')

/** Entegratörden hemen alır; kuyruğa girer, belgeler birkaç saniye içinde listelenir. İzin: edocument.inbox.read */
export const SyncInbox = defineCommand<Record<string, never>, void>('edocument.sync-inbox.v1')
/**
 * Ticari faturaya ya da irsaliyeye yanıt. Ret gerekçe ister. İrsaliyede satır verilmezse kabulde tamamı teslim
 * alınmış, rette tamamı reddedilmiş sayılır. İzin: edocument.inbox.respond
 */
export const RespondInbox = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly accept: boolean
    readonly reason?: string
    readonly lines?: ReadonlyArray<{ readonly lineNo: string; readonly rejected: string }>
  },
  InboxDetailDto
>('edocument.respond-inbox.v1')
/** İşlem gerekmeyen belgeyi listeden kaldırır ya da geri alır. İzin: edocument.inbox.convert */
export const IgnoreInbox = defineCommand<
  { readonly id: string; readonly version: number; readonly ignored: boolean },
  InboxDetailDto
>('edocument.ignore-inbox.v1')

/** Dönüştürme ekranının verisi: gönderenin carisi, satırların ürün eşleşmesi ve bağlanabilecek açık kayıtlar. */
export interface InboxConversionDto {
  readonly target: 'bill' | 'receipt'
  /** Dönüştürülemiyorsa gerekçesi */
  readonly blocker: string
  /** Gönderenin VKN'siyle bulunan cari; yoksa dönüştürürken tedarikçi kartı açılır */
  readonly partner: { readonly id: string; readonly name: string } | null
  readonly lines: ReadonlyArray<{
    readonly lineNo: string
    readonly variantId: string
  }>
  readonly products: ReadonlyArray<{ readonly id: string; readonly code: string; readonly name: string }>
  /** Yeni kayıt açmak yerine bağlanabilecek taslak alış faturaları ya da bekleyen mal kabuller */
  readonly candidates: ReadonlyArray<{ readonly id: string; readonly label: string; /** Aynı belge numarasıyla elle girilmiş fatura */ readonly sameNumber: boolean }>
}
/** İzin: edocument.inbox.convert */
export const GetInboxConversion = defineQuery<{ readonly id: string }, InboxConversionDto>('edocument.get-inbox-conversion.v1')
/**
 * e-Faturadan taslak alış faturası, e-İrsaliyeden mal kabul emri açar; `targetId` verilirse belgeyi var olan kayda
 * bağlar. Kullanıcının finansta ya da stokta kayıt açma izni ayrıca aranır. İzin: edocument.inbox.convert
 */
export const ConvertInbox = defineCommand<
  {
    readonly id: string
    readonly version: number
    readonly targetId?: string
    /** Yanıt bekleyen belge aynı adımda bütünüyle kabul edilir. İzin: edocument.inbox.respond */
    readonly accept?: boolean
    /** Satırın ürünü; faturada boş satır açıklamasıyla aktarılır, irsaliyede her satır ürün ister */
    readonly lines?: ReadonlyArray<{ readonly lineNo: string; readonly variantId?: string }>
  },
  { readonly document: InboxDetailDto; readonly warnings: readonly string[] }
>('edocument.convert-inbox.v1')
