/** Arıza bildirimleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

/** Öncelik seçenekleri */
export const RequestPriorityOptions = translated([
  { value: 'low', label: 'Düşük' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Yüksek' },
  { value: 'urgent', label: 'Acil' },
] as const)
export type RequestPriority = (typeof RequestPriorityOptions)[number]['value']

export interface RequestDto {
  readonly id: string
  readonly number: string
  readonly equipmentId: string
  readonly description: string
  readonly equipmentStopped: boolean
  readonly priority: RequestPriority
  readonly failureCodeId: string | null
  readonly reportedById: string
  readonly workOrderId: string | null
  readonly rejectReason: string
  readonly status: RequestStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface RequestInput {
  readonly equipmentId: string
  readonly description: string
  readonly equipmentStopped?: boolean
  readonly priority: RequestPriority
  readonly failureCodeId?: string
  readonly reportedById: string
}

/** İzin: maintenance.request.read */
export const ListRequests = defineQuery<Record<string, never>, RequestDto[]>('maintenance.list-requests.v1')
/** İzin: maintenance.request.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageRequests = defineQuery<{ readonly grid: PageRequest }, PageResult<RequestDto>>('maintenance.page-requests.v1')
/** İzin: maintenance.request.read */
export const GetRequest = defineQuery<{ readonly id: string }, RequestDto>('maintenance.get-request.v1')
/** İzin: maintenance.request.create */
export const CreateRequest = defineCommand<RequestInput, RequestDto>('maintenance.create-request.v1')
/** İzin: maintenance.request.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateRequest = defineCommand<
  RequestInput & { readonly id: string; readonly version: number },
  RequestDto
>('maintenance.update-request.v1')
/** İzin: maintenance.request.delete */
export const DeleteRequest = defineCommand<{ readonly id: string }, void>('maintenance.delete-request.v1')

export type RequestStatus = 'new' | 'accepted' | 'rejected'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const RequestMachine = translated({
  initial: 'new',
  states: [
    { id: 'new', label: 'Yeni', tone: 'warning' },
    { id: 'accepted', label: 'Kabul edildi', tone: 'success' },
    { id: 'rejected', label: 'Reddedildi', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'accept', label: 'Kabul et ve iş emri aç', from: ['new'], to: 'accepted', group: 'Süreç' },
    { id: 'reject', label: 'Reddet', from: ['new'], to: 'rejected', group: 'Süreç' },
  ],
} as const satisfies {
  initial: RequestStatus
  states: ReadonlyArray<{ id: RequestStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly RequestStatus[]; to: RequestStatus; group: string }>
})

/** İzin: maintenance.request.accept. Kabul et ve iş emri aç: new → accepted */
export const AcceptRequest = defineCommand<{ readonly id: string; readonly version: number }, RequestDto>(
  'maintenance.accept-request.v1'
)

/** İzin: maintenance.request.reject. Reddet: new → rejected */
export const RejectRequest = defineCommand<{ readonly id: string; readonly version: number; readonly rejectReason: string }, RequestDto>(
  'maintenance.reject-request.v1'
)
/** İzin: maintenance.request.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListRequestLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('maintenance.list-request-link-choices.v1')
export interface RequestTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: maintenance.request.read. Kaydın geçmişi, en yeni önce. */
export const GetRequestTimeline = defineQuery<{ readonly id: string }, RequestTimelineItem[]>('maintenance.get-request-timeline.v1')
