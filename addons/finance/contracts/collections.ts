/** Tahsilat takibi (ADR-0081): aranacak müşteriler, görüşme notu, ödeme sözü, hatırlatma e-postası ve cari özeti. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export const CollectionChannelOptions = translated([
  { value: 'call', label: 'Telefon' },
  { value: 'email', label: 'E-posta' },
  { value: 'visit', label: 'Yüz yüze' },
  { value: 'message', label: 'Mesaj' },
] as const)
export const CollectionResultOptions = translated([
  { value: 'promised', label: 'Ödeme sözü verdi' },
  { value: 'follow_up', label: 'Görüşüldü, yeniden aranacak' },
  { value: 'unreachable', label: 'Ulaşılamadı' },
  { value: 'disputed', label: 'Borca itiraz etti' },
  { value: 'reminded', label: 'Hatırlatma gönderildi' },
] as const)
export type CollectionChannelDto = (typeof CollectionChannelOptions)[number]['value']
export type CollectionResultDto = (typeof CollectionResultOptions)[number]['value']
/** `broken`: söz günü geçti para gelmedi, `new`: hiç görüşülmedi, `due`: yeniden arama günü geldi */
export type CollectionStateDto = 'broken' | 'new' | 'due' | 'promised' | 'disputed' | 'waiting'

export interface CollectionNoteDto {
  readonly id: string
  readonly date: string
  readonly channel: CollectionChannelDto
  readonly result: CollectionResultDto
  readonly promiseDate: string
  /** TL */
  readonly promiseAmount: string
  /** Söz verilen tutar görüşmeden sonra geldi; söz yoksa null */
  readonly promiseKept: boolean | null
  readonly followUpOn: string
  readonly contactName: string
  readonly note: string
  readonly userName: string
}

/** Tutarlar TL; dövizli alacak belge kuruyladır. */
export interface CollectionRowDto {
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  readonly phone: string
  readonly overdue: string
  readonly oldestDays: number
  /** Faturaya bağlanmamış tahsilat: gerçek gecikme bundan azdır */
  readonly unapplied: string
  readonly state: CollectionStateDto
  /** Bugün aranması gerekiyor */
  readonly needsCall: boolean
  readonly last: CollectionNoteDto | null
}
/** İzin: finance.ledger.read. Vadesi geçmiş alacağı olan müşteriler, önce aranacaklar. */
export const ListCollections = defineQuery<Record<string, never>, CollectionRowDto[]>('finance.list-collections.v1')

/** Cari sayfasının özeti (TL). Kart bilgisi cariyi görme izni yoksa boş kalır. */
export interface PartnerAccountDto {
  readonly id: string
  readonly name: string
  readonly code: string
  readonly isCustomer: boolean
  readonly isSupplier: boolean
  readonly phone: string
  readonly email: string
  /** Muhasebe, yoksa birincil ilgili kişi */
  readonly contactName: string
  readonly salesRepName: string
  readonly riskStatus: string
  readonly creditLimit: string | null
  readonly creditLimitCurrency: string | null
  /** Borç − alacak: pozitifse müşteri bize borçlu */
  readonly balance: string
  readonly receivable: { readonly total: string; readonly overdue: string; readonly oldestDays: number; readonly unapplied: string }
  readonly payable: { readonly total: string; readonly overdue: string; readonly oldestDays: number; readonly unapplied: string }
  /** Risk sayılan, tahsil edilmemiş çek ve senetler */
  readonly cheques: string
  readonly exposure: string
  /** Son bir yılda kapanan satış faturalarının vadeye göre ortalama gecikmesi (gün, tutarla ağırlıklı); veri yoksa null */
  readonly averageDelay: number | null
  readonly lastReceipt: { readonly date: string; readonly amount: string } | null
  /** Vadesi geçmiş alacağı yoksa null */
  readonly state: CollectionStateDto | null
  readonly notes: readonly CollectionNoteDto[]
}
/** İzin: finance.ledger.read */
export const GetPartnerAccount = defineQuery<{ readonly id: string }, PartnerAccountDto>('finance.get-partner-account.v1')

export interface CollectionNoteInput {
  readonly partnerId: string
  readonly channel: CollectionChannelDto
  readonly result: CollectionResultDto
  /** Ödeme sözünde zorunlu */
  readonly promiseDate?: string
  /** TL; boşsa vadesi geçmiş alacağın tamamı */
  readonly promiseAmount?: string
  /** Boşsa ayardaki süre kadar sonra; sözde söz verilen gündür */
  readonly followUpOn?: string
  readonly contactName?: string
  readonly note?: string
}
/** İzin: finance.collection.manage */
export const AddCollectionNote = defineCommand<CollectionNoteInput, { readonly id: string }>('finance.add-collection-note.v1')

export interface OpenItemsPdfDto {
  readonly filename: string
  readonly data: Uint8Array
}
/** İzin: finance.ledger.read. Müşterinin açık faturaları ve banka hesaplarımız */
export const GetOpenItemsPdf = defineQuery<{ readonly partnerId: string }, OpenItemsPdfDto>('finance.get-open-items-pdf.v1')
export interface ReminderDraftDto {
  /** Kurulumda e-posta gönderimi açık mı */
  readonly canSend: boolean
  readonly recipient: string
  readonly subject: string
  readonly body: string
}
/** İzin: finance.ledger.read */
export const GetReminderDraft = defineQuery<{ readonly partnerId: string }, ReminderDraftDto>('finance.get-reminder-draft.v1')
/** İzin: finance.collection.manage. Açık fatura listesi PDF olarak eklenir; görüşme geçmişine "hatırlatma gönderildi" yazılır. */
export const SendPaymentReminder = defineCommand<
  { readonly partnerId: string; readonly recipient: string; readonly subject: string; readonly body: string },
  { readonly id: string }
>('finance.send-payment-reminder.v1')
