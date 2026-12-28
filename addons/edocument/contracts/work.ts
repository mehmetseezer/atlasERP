/** Çalışma alanı, kesinleşmeyi bekleyen faturalar, dönem kontrolü ve kurulum rehberi sözleşmeleri. */
import { defineQuery } from '@atlas/sdk'
import type { DocumentKindDto, InvoicePlanDto } from './documents.ts'
import type { InboxKindDto } from './inbox.ts'

/**
 * Yapılacak iş: `fix` hatalı ya da gönderilemeyen belge, `decide` alıcının reddettiği belge, `cancel` entegratöre
 * iletilemeyen iptal, `send` elle gönderilmeyi bekleyen belge, `answer` yanıt bekleyen gelen belge, `convert` kayda
 * alınmamış gelen belge.
 */
export type WorkKindDto = 'answer' | 'fix' | 'cancel' | 'decide' | 'send' | 'convert'
export interface WorkItemDto {
  readonly work: WorkKindDto
  readonly direction: 'out' | 'in'
  readonly documentKind: DocumentKindDto
  readonly id: string
  readonly documentNo: string
  readonly partnerName: string
  readonly issueDate: string
  /** İrsaliyede "0.00" */
  readonly total: string
  readonly currencyCode: string
  /** Hata ya da ret gerekçesi */
  readonly reason: string
  /** Yanıt verilebilecek son güne kalan gün; süresi yoksa null */
  readonly daysLeft: number | null
}
export interface WorklistDto {
  /** Aciliyet sırasıyla; en çok 200 */
  readonly items: readonly WorkItemDto[]
  readonly counts: Readonly<Record<WorkKindDto, number>>
  /** Kesinleşmeyi bekleyen satış ve alış iade faturaları; finansı ya da e-belgeleri göremeyen kullanıcıda null */
  readonly drafts: number | null
  /** Kuyrukta ya da gönderiliyor; kullanıcıdan iş beklemez */
  readonly inProgress: number
  /** Etkin entegratör deneme entegratörü: belgeler GİB'e gitmez */
  readonly testProvider: boolean
  /** Gelen belgelerin son alınışı ve varsa hatası */
  readonly inbox: { readonly syncedAt: string; readonly error: string } | null
}
/** Kullanıcının izinleriyle görebildiği işler. İzin: edocument.workspace.read */
export const GetWorklist = defineQuery<Record<string, never>, WorklistDto>('edocument.get-worklist.v1')

export interface PendingInvoiceDto {
  readonly id: string
  /** `sale` ya da `purchase_return` */
  readonly type: string
  readonly status: 'draft' | 'pending_approval'
  readonly partnerId: string
  readonly partnerName: string
  readonly invoiceDate: string
  readonly total: string
  readonly currencyCode: string
  readonly plan: InvoicePlanDto
}
/**
 * Kesinleşmemiş satış ve alış iade faturaları: hangisinden hangi e-belge çıkacak, hangisinin eksiği var. En yeni 100
 * fatura. İzin: edocument.document.read; yalnızca finansta görebildiği faturalar döner.
 */
export const ListPendingInvoices = defineQuery<Record<string, never>, { readonly rows: readonly PendingInvoiceDto[]; readonly total: number }>(
  'edocument.list-pending-invoices.v1'
)

export interface PeriodAmountDto {
  readonly currencyCode: string
  readonly amount: string
}
export interface PeriodOutgoingDto {
  readonly kind: DocumentKindDto
  /** Alıcıya giden; reddedilen ve iptal edilen sayılmaz */
  readonly done: number
  readonly amounts: readonly PeriodAmountDto[]
  /** Kuyrukta, hatalı ya da gönderilemeyen */
  readonly open: number
  readonly rejected: number
  readonly cancelled: number
}
export interface PeriodIncomingDto {
  readonly kind: InboxKindDto
  readonly total: number
  readonly amounts: readonly PeriodAmountDto[]
  readonly converted: number
  /** Kayda alınmamış ya da yanıtlanmamış */
  readonly open: number
  readonly rejected: number
  readonly ignored: number
}
export interface PeriodCheckDto {
  /** YYYY-AA */
  readonly month: string
  readonly outgoing: readonly PeriodOutgoingDto[]
  readonly incoming: readonly PeriodIncomingDto[]
  /** Dönem kapanmadan bitmesi gereken işler */
  readonly open: readonly WorkItemDto[]
  /** Kesinleşmiş ama e-belgesi olmayan faturalar; finansı göremeyen kullanıcıda null */
  readonly undocumented: ReadonlyArray<{
    readonly id: string
    readonly type: string
    readonly number: string
    readonly partnerName: string
    readonly invoiceDate: string
    readonly total: string
    readonly currencyCode: string
  }> | null
  /** Dönemdeki kesinleşmemiş satış ve alış iade faturaları; finansı göremeyen kullanıcıda null */
  readonly drafts: number | null
}
/** Belge tarihine göre ayın özeti. İzin: edocument.document.read; gelen belgeler için edocument.inbox.read ayrıca aranır */
export const GetPeriodCheck = defineQuery<{ readonly month: string }, PeriodCheckDto>('edocument.get-period-check.v1')

export type SetupStepKey = 'company' | 'series' | 'start' | 'provider' | 'taxpayers'
export interface SetupStepDto {
  readonly key: SetupStepKey
  readonly done: boolean
  /** Eksikler ya da bilinmesi gerekenler */
  readonly notes: readonly string[]
}
export interface SetupStatusDto {
  readonly steps: readonly SetupStepDto[]
  readonly companyId: string
  /** Fatura ya da irsaliye e-belgeye dönüşüyor */
  readonly started: boolean
}
/** Kurulum rehberi. İzin: edocument.settings.manage */
export const GetSetupStatus = defineQuery<Record<string, never>, SetupStatusDto>('edocument.get-setup-status.v1')
