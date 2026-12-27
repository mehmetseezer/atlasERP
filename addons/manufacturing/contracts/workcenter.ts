/** İş merkezleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Çalışma haftası seçenekleri */
export const WorkcenterWorkWeekOptions = translated([
  { value: 'five', label: 'Pazartesi - Cuma' },
  { value: 'six', label: 'Pazartesi - Cumartesi' },
  { value: 'seven', label: 'Her gün' },
] as const)
export type WorkcenterWorkWeek = (typeof WorkcenterWorkWeekOptions)[number]['value']

export interface WorkcenterDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly capacityHours: string
  readonly efficiency: string
  readonly costPerHour: string
  readonly workWeek: WorkcenterWorkWeek
  readonly supplierId: string | null
  readonly leadDays: number | null
  readonly downReason: string
  readonly notes: string
  readonly status: WorkcenterStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface WorkcenterInput {
  readonly code: string
  readonly name: string
  readonly capacityHours: string
  readonly efficiency: string
  readonly costPerHour: string
  /** Boşsa pazartesi - cuma */
  readonly workWeek?: WorkcenterWorkWeek
  readonly supplierId?: string
  readonly leadDays?: number
  readonly downReason?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: manufacturing.workcenter.read */
export const ListWorkcenters = defineQuery<Record<string, never>, WorkcenterDto[]>('manufacturing.list-workcenters.v1')
/** İzin: manufacturing.workcenter.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageWorkcenters = defineQuery<{ readonly grid: PageRequest }, PageResult<WorkcenterDto>>('manufacturing.page-workcenters.v1')
/** İzin: manufacturing.workcenter.read */
export const GetWorkcenter = defineQuery<{ readonly id: string }, WorkcenterDto>('manufacturing.get-workcenter.v1')
/** İzin: manufacturing.workcenter.create */
export const CreateWorkcenter = defineCommand<WorkcenterInput, WorkcenterDto>('manufacturing.create-workcenter.v1')
/** İzin: manufacturing.workcenter.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateWorkcenter = defineCommand<
  WorkcenterInput & { readonly id: string; readonly version: number },
  WorkcenterDto
>('manufacturing.update-workcenter.v1')
/** İzin: manufacturing.workcenter.delete */
export const DeleteWorkcenter = defineCommand<{ readonly id: string }, void>('manufacturing.delete-workcenter.v1')

export type WorkcenterStatus = 'active' | 'down' | 'maintenance' | 'closed'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const WorkcenterMachine = translated({
  initial: 'active',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['active', 'down', 'maintenance'],
  states: [
    { id: 'active', label: 'Çalışıyor', tone: 'success' },
    { id: 'down', label: 'Arızalı', tone: 'danger', aside: true },
    { id: 'maintenance', label: 'Bakımda', tone: 'warning', aside: true },
    { id: 'closed', label: 'Kapalı', aside: true },
  ],
  transitions: [
    { id: 'down', label: 'Arızalı işaretle', from: ['active', 'maintenance'], to: 'down', group: 'Süreç' },
    { id: 'maintain', label: 'Bakıma al', from: ['active', 'down'], to: 'maintenance', group: 'Süreç' },
    { id: 'up', label: 'Yeniden çalıştır', from: ['down', 'maintenance', 'closed'], to: 'active', group: 'Süreç' },
    { id: 'close', label: 'Kullanımdan kaldır', from: ['active', 'maintenance'], to: 'closed', group: 'Süreç' },
  ],
} as const satisfies {
  initial: WorkcenterStatus
  editable: readonly WorkcenterStatus[]
  states: ReadonlyArray<{ id: WorkcenterStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly WorkcenterStatus[]; to: WorkcenterStatus; group: string }>
})

/** İzin: manufacturing.workcenter.down. Arızalı işaretle: active | maintenance → down */
export const DownWorkcenter = defineCommand<{ readonly id: string; readonly version: number }, WorkcenterDto>(
  'manufacturing.down-workcenter.v1'
)

/** İzin: manufacturing.workcenter.maintain. Bakıma al: active | down → maintenance */
export const MaintainWorkcenter = defineCommand<{ readonly id: string; readonly version: number }, WorkcenterDto>(
  'manufacturing.maintain-workcenter.v1'
)

/** İzin: manufacturing.workcenter.up. Yeniden çalıştır: down | maintenance | closed → active */
export const UpWorkcenter = defineCommand<{ readonly id: string; readonly version: number }, WorkcenterDto>(
  'manufacturing.up-workcenter.v1'
)

/** İzin: manufacturing.workcenter.close. Kullanımdan kaldır: active | maintenance → closed */
export const CloseWorkcenter = defineCommand<{ readonly id: string; readonly version: number }, WorkcenterDto>(
  'manufacturing.close-workcenter.v1'
)
/** İzin: manufacturing.workcenter.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListWorkcenterLinkChoices = defineQuery<
  { readonly source: 'contactsPartner' },
  Array<{ readonly value: string; readonly label: string }>
>('manufacturing.list-workcenter-link-choices.v1')
/** İş merkezi ekranında başka modüllerin paneli. */
export const WorkcenterPanel = definePanelSlot<{ readonly workcenterId: string; readonly status: string }>(
  'manufacturing.workcenter-panel'
)
export interface WorkcenterTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: manufacturing.workcenter.read. Kaydın geçmişi, en yeni önce. */
export const GetWorkcenterTimeline = defineQuery<{ readonly id: string }, WorkcenterTimelineItem[]>('manufacturing.get-workcenter-timeline.v1')
/** İzin: manufacturing.workcenter.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetWorkcenterCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'manufacturing.get-workcenter-custom-fields.v1'
)
