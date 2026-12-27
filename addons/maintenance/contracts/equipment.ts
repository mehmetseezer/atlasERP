/** Ekipmanlar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kritiklik seçenekleri */
export const EquipmentCriticalityOptions = translated([
  { value: 'A', label: 'A · Kritik' },
  { value: 'B', label: 'B · Önemli' },
  { value: 'C', label: 'C · Düşük' },
] as const)
export type EquipmentCriticality = (typeof EquipmentCriticalityOptions)[number]['value']

export interface EquipmentDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly typeId: string | null
  readonly parentId: string | null
  readonly location: string
  readonly criticality: EquipmentCriticality
  readonly teamId: string | null
  readonly workcenterId: string
  readonly assetId: string
  readonly manufacturer: string
  readonly model: string
  readonly serialNo: string
  readonly commissionedOn: string | null
  readonly warrantyUntil: string | null
  readonly downReason: string
  readonly notes: string
  readonly status: EquipmentStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface EquipmentInput {
  readonly code: string
  readonly name: string
  readonly typeId?: string
  readonly parentId?: string
  readonly location?: string
  readonly criticality: EquipmentCriticality
  readonly teamId?: string
  readonly workcenterId?: string
  readonly assetId?: string
  readonly manufacturer?: string
  readonly model?: string
  readonly serialNo?: string
  readonly commissionedOn?: string
  readonly warrantyUntil?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: maintenance.equipment.read */
export const ListEquipmentList = defineQuery<Record<string, never>, EquipmentDto[]>('maintenance.list-equipment-list.v1')
/** İzin: maintenance.equipment.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageEquipmentList = defineQuery<{ readonly grid: PageRequest }, PageResult<EquipmentDto>>('maintenance.page-equipment-list.v1')
/** İzin: maintenance.equipment.read */
export const GetEquipment = defineQuery<{ readonly id: string }, EquipmentDto>('maintenance.get-equipment.v1')
/** İzin: maintenance.equipment.create */
export const CreateEquipment = defineCommand<EquipmentInput, EquipmentDto>('maintenance.create-equipment.v1')
/** İzin: maintenance.equipment.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateEquipment = defineCommand<
  EquipmentInput & { readonly id: string; readonly version: number },
  EquipmentDto
>('maintenance.update-equipment.v1')
/** İzin: maintenance.equipment.delete */
export const DeleteEquipment = defineCommand<{ readonly id: string }, void>('maintenance.delete-equipment.v1')

export type EquipmentStatus = 'operational' | 'down' | 'in_maintenance' | 'retired'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const EquipmentMachine = translated({
  initial: 'operational',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['operational', 'down', 'in_maintenance'],
  states: [
    { id: 'operational', label: 'Çalışıyor', tone: 'success' },
    { id: 'down', label: 'Arızalı', tone: 'danger', aside: true },
    { id: 'in_maintenance', label: 'Bakımda', tone: 'warning', aside: true },
    { id: 'retired', label: 'Kullanım dışı', aside: true },
  ],
  transitions: [
    { id: 'down', label: 'Arızalı işaretle', from: ['operational'], to: 'down', group: 'Süreç' },
    { id: 'maintain', label: 'Bakıma al', from: ['operational', 'down'], to: 'in_maintenance', group: 'Süreç' },
    { id: 'up', label: 'Yeniden çalıştır', from: ['down', 'in_maintenance'], to: 'operational', group: 'Süreç' },
    { id: 'retire', label: 'Kullanımdan kaldır', from: ['operational', 'down'], to: 'retired', group: 'Süreç' },
    { id: 'restore', label: 'Yeniden devreye al', from: ['retired'], to: 'operational', group: 'Süreç' },
  ],
} as const satisfies {
  initial: EquipmentStatus
  editable: readonly EquipmentStatus[]
  states: ReadonlyArray<{ id: EquipmentStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly EquipmentStatus[]; to: EquipmentStatus; group: string }>
})

/** İzin: maintenance.equipment.down. Arızalı işaretle: operational → down */
export const DownEquipment = defineCommand<{ readonly id: string; readonly version: number; readonly downReason: string }, EquipmentDto>(
  'maintenance.down-equipment.v1'
)

/** İzin: maintenance.equipment.maintain. Bakıma al: operational | down → in_maintenance */
export const MaintainEquipment = defineCommand<{ readonly id: string; readonly version: number }, EquipmentDto>(
  'maintenance.maintain-equipment.v1'
)

/** İzin: maintenance.equipment.up. Yeniden çalıştır: down | in_maintenance → operational */
export const UpEquipment = defineCommand<{ readonly id: string; readonly version: number }, EquipmentDto>(
  'maintenance.up-equipment.v1'
)

/** İzin: maintenance.equipment.retire. Kullanımdan kaldır: operational | down → retired */
export const RetireEquipment = defineCommand<{ readonly id: string; readonly version: number }, EquipmentDto>(
  'maintenance.retire-equipment.v1'
)

/** İzin: maintenance.equipment.restore. Yeniden devreye al: retired → operational */
export const RestoreEquipment = defineCommand<{ readonly id: string; readonly version: number }, EquipmentDto>(
  'maintenance.restore-equipment.v1'
)
/** Ekipman ekranında başka modüllerin paneli. */
export const EquipmentPanel = definePanelSlot<{ readonly equipmentId: string; readonly status: string }>(
  'maintenance.equipment-panel'
)
export interface EquipmentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: maintenance.equipment.read. Kaydın geçmişi, en yeni önce. */
export const GetEquipmentTimeline = defineQuery<{ readonly id: string }, EquipmentTimelineItem[]>('maintenance.get-equipment-timeline.v1')
/** İzin: maintenance.equipment.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetEquipmentCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'maintenance.get-equipment-custom-fields.v1'
)
