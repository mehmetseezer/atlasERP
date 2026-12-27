/** İş emirleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kaynak seçenekleri */
export const WorkOrderSourceOptions = translated([
  { value: 'manual', label: 'Elle' },
  { value: 'sales', label: 'Satış siparişi' },
  { value: 'mrp', label: 'İhtiyaç planlaması' },
  { value: 'reorder', label: 'Yeniden sipariş kuralı' },
] as const)
export type WorkOrderSource = (typeof WorkOrderSourceOptions)[number]['value']

export interface WorkOrderDto {
  readonly id: string
  readonly number: string
  readonly variantId: string
  readonly bomId: string
  readonly routingId: string | null
  readonly qtyPlanned: string
  readonly warehouseId: string
  readonly plannedStart: string | null
  readonly plannedEnd: string | null
  readonly lotNo: string
  readonly source: WorkOrderSource
  readonly sourceId: string
  readonly sourceLineId: string
  readonly sourceNo: string
  readonly qtyProduced: string | null
  readonly qtyScrapped: string | null
  readonly actualStart: string | null
  readonly actualEnd: string | null
  readonly notes: string
  readonly status: WorkOrderStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

/** Kaynak, üretilen miktar ve gerçekleşen tarihleri sistem yazar; girdide yer almaz. */
export interface WorkOrderInput {
  readonly variantId: string
  /** Boşsa ürünün geçerli varsayılan reçetesi */
  readonly bomId?: string
  /** Boşsa reçetenin rotası */
  readonly routingId?: string
  readonly qtyPlanned: string
  readonly warehouseId: string
  readonly plannedStart?: string
  readonly plannedEnd?: string
  readonly lotNo?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: manufacturing.work-order.read */
export const ListWorkOrders = defineQuery<Record<string, never>, WorkOrderDto[]>('manufacturing.list-work-orders.v1')
/** İzin: manufacturing.work-order.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageWorkOrders = defineQuery<{ readonly grid: PageRequest }, PageResult<WorkOrderDto>>('manufacturing.page-work-orders.v1')
/** İzin: manufacturing.work-order.read */
export const GetWorkOrder = defineQuery<{ readonly id: string }, WorkOrderDto>('manufacturing.get-work-order.v1')
/** İzin: manufacturing.work-order.create */
export const CreateWorkOrder = defineCommand<WorkOrderInput, WorkOrderDto>('manufacturing.create-work-order.v1')
/** İzin: manufacturing.work-order.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateWorkOrder = defineCommand<
  WorkOrderInput & { readonly id: string; readonly version: number },
  WorkOrderDto
>('manufacturing.update-work-order.v1')
/** İzin: manufacturing.work-order.delete */
export const DeleteWorkOrder = defineCommand<{ readonly id: string }, void>('manufacturing.delete-work-order.v1')

export type WorkOrderStatus = 'planned' | 'released' | 'in_progress' | 'on_hold' | 'done' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const WorkOrderMachine = translated({
  initial: 'planned',
  states: [
    { id: 'planned', label: 'Planlandı' },
    { id: 'released', label: 'Serbest', tone: 'info' },
    { id: 'in_progress', label: 'Üretimde', tone: 'info' },
    { id: 'on_hold', label: 'Beklemede', tone: 'warning', aside: true },
    { id: 'done', label: 'Tamamlandı', tone: 'success' },
    { id: 'cancelled', label: 'İptal', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'release', label: 'Serbest bırak', from: ['planned'], to: 'released', group: 'Süreç' },
    { id: 'start', label: 'Üretime başla', from: ['released'], to: 'in_progress', group: 'Süreç' },
    { id: 'hold', label: 'Beklet', from: ['in_progress'], to: 'on_hold', group: 'Süreç' },
    { id: 'resume', label: 'Devam et', from: ['on_hold'], to: 'in_progress', group: 'Süreç' },
    { id: 'complete', label: 'Tamamla', from: ['in_progress'], to: 'done', group: 'Süreç' },
    { id: 'cancel', label: 'İptal et', from: ['planned', 'released', 'in_progress', 'on_hold'], to: 'cancelled', group: 'Süreç' },
  ],
} as const satisfies {
  initial: WorkOrderStatus
  states: ReadonlyArray<{ id: WorkOrderStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly WorkOrderStatus[]; to: WorkOrderStatus; group: string }>
})

/** İzin: manufacturing.work-order.release. Serbest bırak: planned → released */
export const ReleaseWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'manufacturing.release-work-order.v1'
)

/** İzin: manufacturing.work-order.start. Üretime başla: released → in_progress */
export const StartWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'manufacturing.start-work-order.v1'
)

/** İzin: manufacturing.work-order.hold. Beklet: in_progress → on_hold */
export const HoldWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'manufacturing.hold-work-order.v1'
)

/** İzin: manufacturing.work-order.resume. Devam et: on_hold → in_progress */
export const ResumeWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'manufacturing.resume-work-order.v1'
)

/** İzin: manufacturing.work-order.complete. Tamamla: in_progress → done */
export const CompleteWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'manufacturing.complete-work-order.v1'
)

/** İzin: manufacturing.work-order.cancel. İptal et: planned | released | in_progress | on_hold → cancelled */
export const CancelWorkOrder = defineCommand<{ readonly id: string; readonly version: number }, WorkOrderDto>(
  'manufacturing.cancel-work-order.v1'
)
/** İzin: manufacturing.work-order.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListWorkOrderLinkChoices = defineQuery<
  { readonly source: 'productVariant' | 'stockWarehouse' },
  Array<{ readonly value: string; readonly label: string }>
>('manufacturing.list-work-order-link-choices.v1')
/** İş emri ekranında başka modüllerin paneli. */
export const WorkOrderPanel = definePanelSlot<{ readonly workOrderId: string; readonly status: string }>(
  'manufacturing.work-order-panel'
)
export interface WorkOrderTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: manufacturing.work-order.read. Kaydın geçmişi, en yeni önce. */
export const GetWorkOrderTimeline = defineQuery<{ readonly id: string }, WorkOrderTimelineItem[]>('manufacturing.get-work-order-timeline.v1')
/** İzin: manufacturing.work-order.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetWorkOrderCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'manufacturing.get-work-order-custom-fields.v1'
)
