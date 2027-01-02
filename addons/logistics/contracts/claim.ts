/** Hasar ve eksik mal sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

/** Ne oldu seçenekleri */
export const ClaimKindOptions = translated([
  { value: 'damaged', label: 'Hasarlı' },
  { value: 'short', label: 'Eksik' },
  { value: 'lost', label: 'Kayıp' },
  { value: 'late', label: 'Geç teslim' },
  { value: 'other', label: 'Diğer' },
] as const)
export type ClaimKind = (typeof ClaimKindOptions)[number]['value']

/** Kim karşılayacak seçenekleri */
export const ClaimLiableOptions = translated([
  { value: 'unknown', label: 'Belli değil' },
  { value: 'carrier', label: 'Nakliyeci' },
  { value: 'insurer', label: 'Sigorta' },
  { value: 'us', label: 'Biz' },
] as const)
export type ClaimLiable = (typeof ClaimLiableOptions)[number]['value']

export interface ClaimDto {
  readonly id: string
  readonly number: string
  readonly orderId: string
  readonly kind: ClaimKind
  readonly foundOn: string
  readonly description: string
  readonly claimAmount: string | null
  readonly agreedAmount: string | null
  readonly liable: ClaimLiable
  readonly recoverAmount: string | null
  readonly policyNo: string
  readonly ownerId: string
  readonly invoiceId: string | null
  readonly closeReason: string
  readonly notes: string
  readonly status: ClaimStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ClaimInput {
  readonly orderId: string
  readonly kind: ClaimKind
  readonly foundOn: string
  readonly description: string
  readonly claimAmount?: string
  readonly agreedAmount?: string
  readonly liable: ClaimLiable
  readonly recoverAmount?: string
  readonly policyNo?: string
  readonly ownerId: string
  readonly notes?: string
}

/** İzin: logistics.claim.read */
export const ListClaims = defineQuery<Record<string, never>, ClaimDto[]>('logistics.list-claims.v1')
/** İzin: logistics.claim.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageClaims = defineQuery<{ readonly grid: PageRequest }, PageResult<ClaimDto>>('logistics.page-claims.v1')
/** İzin: logistics.claim.read */
export const GetClaim = defineQuery<{ readonly id: string }, ClaimDto>('logistics.get-claim.v1')
/** İzin: logistics.claim.create */
export const CreateClaim = defineCommand<ClaimInput, ClaimDto>('logistics.create-claim.v1')
/** İzin: logistics.claim.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateClaim = defineCommand<
  ClaimInput & { readonly id: string; readonly version: number },
  ClaimDto
>('logistics.update-claim.v1')
/** İzin: logistics.claim.delete */
export const DeleteClaim = defineCommand<{ readonly id: string }, void>('logistics.delete-claim.v1')

export type ClaimStatus = 'open' | 'accepted' | 'settled' | 'rejected'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ClaimMachine = translated({
  initial: 'open',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['open', 'accepted'],
  states: [
    { id: 'open', label: 'İnceleniyor', tone: 'warning' },
    { id: 'accepted', label: 'Kabul edildi', tone: 'info' },
    { id: 'settled', label: 'Kapandı', tone: 'success' },
    { id: 'rejected', label: 'Reddedildi', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'accept', label: 'Kabul et', from: ['open'], to: 'accepted', group: 'Süreç' },
    { id: 'settle', label: 'Kapat', from: ['accepted'], to: 'settled', group: 'Süreç' },
    { id: 'reject', label: 'Reddet', from: ['open'], to: 'rejected', group: 'Süreç' },
  ],
} as const satisfies {
  initial: ClaimStatus
  editable: readonly ClaimStatus[]
  states: ReadonlyArray<{ id: ClaimStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ClaimStatus[]; to: ClaimStatus; group: string }>
})

/** İzin: logistics.claim.accept. Kabul et: open → accepted */
export const AcceptClaim = defineCommand<{ readonly id: string; readonly version: number; readonly agreedAmount: string }, ClaimDto>(
  'logistics.accept-claim.v1'
)

/** İzin: logistics.claim.settle. Kapat: accepted → settled */
export const SettleClaim = defineCommand<{ readonly id: string; readonly version: number }, ClaimDto>(
  'logistics.settle-claim.v1'
)

/** İzin: logistics.claim.reject. Reddet: open → rejected */
export const RejectClaim = defineCommand<{ readonly id: string; readonly version: number; readonly closeReason: string }, ClaimDto>(
  'logistics.reject-claim.v1'
)
/** İzin: logistics.claim.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListClaimLinkChoices = defineQuery<
  { readonly source: 'baseUser' | 'financeInvoice' },
  Array<{ readonly value: string; readonly label: string }>
>('logistics.list-claim-link-choices.v1')
export interface ClaimTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: logistics.claim.read. Kaydın geçmişi, en yeni önce. */
export const GetClaimTimeline = defineQuery<{ readonly id: string }, ClaimTimelineItem[]>('logistics.get-claim-timeline.v1')
