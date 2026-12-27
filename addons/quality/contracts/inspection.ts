/** Muayeneler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kontrol noktası seçenekleri */
export const InspectionTriggerOptions = translated([
  { value: 'receipt', label: 'Mal kabul' },
  { value: 'operation', label: 'Operasyon' },
  { value: 'delivery', label: 'Sevkiyat' },
  { value: 'manual', label: 'Elle' },
] as const)
export type InspectionTrigger = (typeof InspectionTriggerOptions)[number]['value']

export interface InspectionDto {
  readonly id: string
  readonly number: string
  readonly planId: string
  readonly variantId: string
  readonly lotNo: string
  readonly qtyReceived: string
  readonly supplierId: string | null
  readonly warehouseId: string
  readonly inspectorId: string | null
  readonly notes: string
  readonly trigger: InspectionTrigger | null
  readonly sourceType: string
  readonly sourceId: string
  readonly sourceNo: string
  readonly blocksShipment: boolean
  readonly held: boolean
  readonly serials: string
  readonly sampleSize: number | null
  readonly acceptNumber: number | null
  readonly qtyAccepted: string | null
  readonly qtyRejected: string | null
  readonly rejectedSerials: string
  readonly decidedOn: string | null
  readonly decisionNote: string
  readonly status: InspectionStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface InspectionInput {
  readonly planId: string
  readonly variantId: string
  readonly lotNo?: string
  readonly qtyReceived: string
  readonly supplierId?: string
  readonly warehouseId?: string
  readonly inspectorId?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: quality.inspection.read */
export const ListInspections = defineQuery<Record<string, never>, InspectionDto[]>('quality.list-inspections.v1')
/** İzin: quality.inspection.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageInspections = defineQuery<{ readonly grid: PageRequest }, PageResult<InspectionDto>>('quality.page-inspections.v1')
/** İzin: quality.inspection.read */
export const GetInspection = defineQuery<{ readonly id: string }, InspectionDto>('quality.get-inspection.v1')
/** İzin: quality.inspection.create */
export const CreateInspection = defineCommand<InspectionInput, InspectionDto>('quality.create-inspection.v1')
/** İzin: quality.inspection.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateInspection = defineCommand<
  InspectionInput & { readonly id: string; readonly version: number },
  InspectionDto
>('quality.update-inspection.v1')
/** İzin: quality.inspection.delete */
export const DeleteInspection = defineCommand<{ readonly id: string }, void>('quality.delete-inspection.v1')

export type InspectionStatus = 'pending' | 'in_progress' | 'passed' | 'conditional' | 'failed' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const InspectionMachine = translated({
  initial: 'pending',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['pending', 'in_progress'],
  states: [
    { id: 'pending', label: 'Bekliyor', tone: 'warning' },
    { id: 'in_progress', label: 'Sürüyor', tone: 'info' },
    { id: 'passed', label: 'Kabul', tone: 'success' },
    { id: 'conditional', label: 'Şartlı kabul', tone: 'warning', aside: true },
    { id: 'failed', label: 'Ret', tone: 'danger', aside: true },
    { id: 'cancelled', label: 'İptal', tone: 'neutral', aside: true },
  ],
  transitions: [
    { id: 'start', label: 'Başlat', from: ['pending'], to: 'in_progress', group: 'Süreç' },
    { id: 'accept', label: 'Kabul et', from: ['in_progress'], to: 'passed', group: 'Süreç' },
    { id: 'deviate', label: 'Şartlı kabul et', from: ['in_progress'], to: 'conditional', group: 'Süreç' },
    { id: 'reject', label: 'Reddet', from: ['in_progress'], to: 'failed', group: 'Süreç' },
    { id: 'cancel', label: 'İptal et', from: ['pending', 'in_progress'], to: 'cancelled', group: 'Süreç' },
  ],
} as const satisfies {
  initial: InspectionStatus
  editable: readonly InspectionStatus[]
  states: ReadonlyArray<{ id: InspectionStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly InspectionStatus[]; to: InspectionStatus; group: string }>
})

/** İzin: quality.inspection.start. Başlat: pending → in_progress */
export const StartInspection = defineCommand<{ readonly id: string; readonly version: number }, InspectionDto>(
  'quality.start-inspection.v1'
)

/** İzin: quality.inspection.accept. Kabul et: in_progress → passed */
export const AcceptInspection = defineCommand<{ readonly id: string; readonly version: number }, InspectionDto>(
  'quality.accept-inspection.v1'
)

/** İzin: quality.inspection.deviate. Şartlı kabul et: in_progress → conditional */
export const DeviateInspection = defineCommand<{ readonly id: string; readonly version: number; readonly decisionNote: string }, InspectionDto>(
  'quality.deviate-inspection.v1'
)

/** İzin: quality.inspection.reject. Reddet: in_progress → failed */
export const RejectInspection = defineCommand<{ readonly id: string; readonly version: number; readonly qtyRejected: string; readonly rejectedSerials?: string; readonly decisionNote?: string }, InspectionDto>(
  'quality.reject-inspection.v1'
)

/** İzin: quality.inspection.cancel. İptal et: pending | in_progress → cancelled */
export const CancelInspection = defineCommand<{ readonly id: string; readonly version: number }, InspectionDto>(
  'quality.cancel-inspection.v1'
)
/** İzin: quality.inspection.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListInspectionLinkChoices = defineQuery<
  { readonly source: 'productVariant' | 'contactsPartner' | 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('quality.list-inspection-link-choices.v1')
/** Muayene ekranında başka modüllerin paneli. */
export const InspectionPanel = definePanelSlot<{ readonly inspectionId: string; readonly status: string }>(
  'quality.inspection-panel'
)
export interface InspectionTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: quality.inspection.read. Kaydın geçmişi, en yeni önce. */
export const GetInspectionTimeline = defineQuery<{ readonly id: string }, InspectionTimelineItem[]>('quality.get-inspection-timeline.v1')
/** İzin: quality.inspection.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetInspectionCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'quality.get-inspection-custom-fields.v1'
)
