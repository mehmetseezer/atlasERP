/** İzin talepleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import {
  defineCommand,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
  type StateTone,
} from '@atlas/sdk'

export interface LeaveRequestDto {
  readonly id: string
  readonly number: string
  readonly employeeId: string
  readonly typeId: string
  readonly startDate: string
  readonly endDate: string
  readonly halfDay: boolean
  readonly days: string | null
  readonly documentNo: string
  readonly reason: string
  readonly approverUserId: string | null
  readonly rejectReason: string
  readonly status: LeaveRequestStatus
  /** Bekleyen onay talebi (base) */
  readonly approvalRequestId: string | null
  /** Son onay reddedildiyse ya da geri çekildiyse nedeni */
  readonly approvalNote: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface LeaveRequestInput {
  readonly employeeId: string
  readonly typeId: string
  readonly startDate: string
  readonly endDate: string
  readonly halfDay?: boolean
  readonly documentNo?: string
  readonly reason?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: hr.leave-request.read */
export const ListLeaveRequests = defineQuery<Record<string, never>, LeaveRequestDto[]>('hr.list-leave-requests.v1')
/** İzin: hr.leave-request.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageLeaveRequests = defineQuery<{ readonly grid: PageRequest }, PageResult<LeaveRequestDto>>('hr.page-leave-requests.v1')
/** İzin: hr.leave-request.read */
export const GetLeaveRequest = defineQuery<{ readonly id: string }, LeaveRequestDto>('hr.get-leave-request.v1')
/** İzin: hr.leave-request.create */
export const CreateLeaveRequest = defineCommand<LeaveRequestInput, LeaveRequestDto>('hr.create-leave-request.v1')
/** İzin: hr.leave-request.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateLeaveRequest = defineCommand<
  LeaveRequestInput & { readonly id: string; readonly version: number },
  LeaveRequestDto
>('hr.update-leave-request.v1')
/** İzin: hr.leave-request.delete */
export const DeleteLeaveRequest = defineCommand<{ readonly id: string }, void>('hr.delete-leave-request.v1')

export type LeaveRequestStatus = 'draft' | 'submitted' | 'pending_approval' | 'approved' | 'rejected' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const LeaveRequestMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'submitted', label: 'Yönetici onayında', tone: 'warning' },
    { id: 'pending_approval', label: 'Onay bekliyor', tone: 'warning', aside: true },
    { id: 'approved', label: 'Onaylandı', tone: 'success' },
    { id: 'rejected', label: 'Reddedildi', tone: 'danger', aside: true },
    { id: 'cancelled', label: 'İptal', aside: true },
  ],
  transitions: [
    { id: 'submit', label: 'Onaya gönder', from: ['draft'], to: 'submitted', group: 'Süreç' },
    { id: 'approve', label: 'Onayla', from: ['submitted'], to: 'approved', group: 'Onay' },
    { id: 'reject', label: 'Reddet', from: ['submitted'], to: 'rejected', group: 'Onay' },
    { id: 'cancel', label: 'İptal et', from: ['submitted', 'pending_approval', 'approved'], to: 'cancelled', group: 'Süreç' },
  ],
} as const satisfies {
  initial: LeaveRequestStatus
  states: ReadonlyArray<{ id: LeaveRequestStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly LeaveRequestStatus[]; to: LeaveRequestStatus; group: string }>
})

/** İzin: hr.leave-request.submit. Onaya gönder: draft → submitted */
export const SubmitLeaveRequest = defineCommand<{ readonly id: string; readonly version: number }, LeaveRequestDto>(
  'hr.submit-leave-request.v1'
)

/** İzin: hr.leave-request.approve. Onayla: submitted → approved */
export const ApproveLeaveRequest = defineCommand<{ readonly id: string; readonly version: number }, LeaveRequestDto>(
  'hr.approve-leave-request.v1'
)

/** İzin: hr.leave-request.reject. Reddet: submitted → rejected */
export const RejectLeaveRequest = defineCommand<{ readonly id: string; readonly version: number; readonly rejectReason: string }, LeaveRequestDto>(
  'hr.reject-leave-request.v1'
)

/** İzin: hr.leave-request.cancel. İptal et: submitted | pending_approval | approved → cancelled */
export const CancelLeaveRequest = defineCommand<{ readonly id: string; readonly version: number }, LeaveRequestDto>(
  'hr.cancel-leave-request.v1'
)
/** İzin: hr.leave-request.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListLeaveRequestLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('hr.list-leave-request-link-choices.v1')
export interface LeaveRequestTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: hr.leave-request.read. Kaydın geçmişi, en yeni önce. */
export const GetLeaveRequestTimeline = defineQuery<{ readonly id: string }, LeaveRequestTimelineItem[]>('hr.get-leave-request-timeline.v1')
/** İzin: hr.leave-request.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetLeaveRequestCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'hr.get-leave-request-custom-fields.v1'
)
