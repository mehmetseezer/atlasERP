/** Bakım iş emirleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tür seçenekleri */
export const WorkOrderTypeOptions = translated([
  { value: 'preventive', label: 'Önleyici' },
  { value: 'corrective', label: 'Düzeltici' },
  { value: 'predictive', label: 'Kestirimci' },
] as const)
export type WorkOrderType = (typeof WorkOrderTypeOptions)[number]['value']

/** Öncelik seçenekleri */
export const WorkOrderPriorityOptions = translated([
  { value: 'low', label: 'Düşük' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Yüksek' },
  { value: 'urgent', label: 'Acil' },
] as const)
export type WorkOrderPriority = (typeof WorkOrderPriorityOptions)[number]['value']

export interface WorkOrderDto {
  readonly id: string
  readonly number: string
  readonly subject: string
  readonly equipmentId: string
  readonly type: WorkOrderType
  readonly priority: WorkOrderPriority
  readonly failureCodeId: string | null
  readonly teamId: string | null
  readonly technicianId: string | null
  readonly plannedStart: string | null
  readonly plannedEnd: string | null
  readonly estimatedMinutes: number | null
  readonly checklistId: string | null
  readonly stopsEquipment: boolean
  readonly description: string
  readonly planId: string | null
  readonly dueOn: string | null
  readonly sourceId: string | null
  readonly actualStart: string | null
  readonly actualEnd: string | null
  readonly downtimeMinutes: number | null
  readonly laborMinutes: number | null
  readonly laborCost: string | null
  readonly partsCost: string | null
  readonly rootCause: string
  readonly resolution: string
  readonly status: WorkOrderStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface WorkOrderInput {
  readonly subject: string
  readonly equipmentId: string
  readonly type: WorkOrderType
  readonly priority: WorkOrderPriority
  readonly failureCodeId?: string
  readonly teamId?: string
  readonly technicianId?: string
  readonly plannedStart?: string
  readonly plannedEnd?: string
  readonly estimatedMinutes?: number
  readonly checklistId?: string
  readonly stopsEquipment?: boolean
  readonly description?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: maintenance.work-order.read */
export const ListWorkOrders = defineQuery<Record<string, never>, WorkOrderDto[]>('maintenance.list-work-orders.v1')
/** İzin: maintenance.work-order.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageWorkOrders = defineQuery<{ readonly grid: PageRequest }, PageResult<WorkOrderDto>>('maintenance.page-work-orders.v1')
/** İzin: maintenance.work-order.read */
export const GetWorkOrder = defineQuery<{ readonly id: string }, WorkOrderDto>('maintenance.get-work-order.v1')
/** İzin: maintenance.work-order.create */
export const CreateWorkOrder = defineCommand<WorkOrderInput, WorkOrderDto>('maintenance.create-work-order.v1')
/** İzin: maintenance.work-order.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateWorkOrder = defineCommand<
  WorkOrderInput & { readonly id: string; readonly version: number },
  WorkOrderDto
>('maintenance.update-work-order.v1')
/** İzin: maintenance.work-order.delete */
export const DeleteWorkOrder = defineCommand<{ readonly id: string }, void>('maintenance.delete-work-order.v1')

export type WorkOrderStatus = 'draft' | 'scheduled' | 'in_progress' | 'waiting_parts' | 'done' | 'verified' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const WorkOrderMachine = translated({
  initial: 'draft',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['draft', 'scheduled', 'in_progress', 'waiting_parts'],
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'scheduled', label: 'Planlandı', tone: 'info' },
    { id: 'in_progress', label: 'Sürüyor', tone: 'info' },
    { id: 'waiting_parts', label: 'Parça bekliyor', tone: 'warning', aside: true },
    { id: 'done', label: 'Tamamlandı', tone: 'success' },
    { id: 'verified', label: 'Doğrulandı', tone: 'success', aside: true },
    { id: 'cancelled', label: 'İptal', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'schedule', label: 'Planla', from: ['draft'], to: 'scheduled', group: 'Süreç' },
    { id: 'start', label: 'Başlat', from: ['draft', 'scheduled'], to: 'in_progress', group: 'Süreç' },
    { id: 'wait', label: 'Parça bekle', from: ['in_progress'], to: 'waiting_parts', group: 'Süreç' },
    { id: 'resume', label: 'Devam et', from: ['waiting_parts'], to: 'in_progress', group: 'Süreç' },
    { id: 'complete', label: 'Tamamla', from: ['in_progress'], to: 'done', group: 'Süreç' },
    { id: 'verify', label: 'Doğrula', from: ['done'], to: 'verified', group: 'Süreç' },
    { id: 'cancel', label: 'İptal et', from: ['draft', 'scheduled', 'in_progress', 'waiting_parts'], to: 'cancelled', group: 'Süreç' },
  ],
} as const satisfies {
  initial: WorkOrderStatus
  editable: readonly WorkOrderStatus[]
  states: ReadonlyArray<{ id: WorkOrderStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly WorkOrderStatus[]; to: WorkOrderStatus; group: string }>
})

/** İzin: maintenance.work-order.schedule. Planla: draft → scheduled */
export const ScheduleWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'maintenance.schedule-work-order.v1'
)

/** İzin: maintenance.work-order.start. Başlat: draft | scheduled → in_progress */
export const StartWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'maintenance.start-work-order.v1'
)

/** İzin: maintenance.work-order.wait. Parça bekle: in_progress → waiting_parts */
export const WaitWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'maintenance.wait-work-order.v1'
)

/** İzin: maintenance.work-order.resume. Devam et: waiting_parts → in_progress */
export const ResumeWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'maintenance.resume-work-order.v1'
)

/** İzin: maintenance.work-order.complete. Tamamla: in_progress → done */
export const CompleteWorkOrder = defineCommand<{ readonly id: string; readonly version: number; readonly resolution?: string; readonly rootCause?: string }, WorkOrderDto>(
  'maintenance.complete-work-order.v1'
)

/** İzin: maintenance.work-order.verify. Doğrula: done → verified */
export const VerifyWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'maintenance.verify-work-order.v1'
)

/** İzin: maintenance.work-order.cancel. İptal et: draft | scheduled | in_progress | waiting_parts → cancelled */
export const CancelWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'maintenance.cancel-work-order.v1'
)
/** İzin: maintenance.work-order.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListWorkOrderLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('maintenance.list-work-order-link-choices.v1')
/** Bakım iş emri ekranında başka modüllerin paneli. */
export const WorkOrderPanel = definePanelSlot<{ readonly workOrderId: string; readonly status: string }>(
  'maintenance.work-order-panel'
)
export interface WorkOrderTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: maintenance.work-order.read. Kaydın geçmişi, en yeni önce. */
export const GetWorkOrderTimeline = defineQuery<{ readonly id: string }, WorkOrderTimelineItem[]>('maintenance.get-work-order-timeline.v1')
/** İzin: maintenance.work-order.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetWorkOrderCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'maintenance.get-work-order-custom-fields.v1'
)
