/** Kontrol planları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'
import type { PlanLineDto, PlanLineInput } from './plan-line.ts'

/** Kontrol noktası seçenekleri */
export const PlanTriggerOptions = translated([
  { value: 'receipt', label: 'Mal kabul' },
  { value: 'operation', label: 'Operasyon' },
  { value: 'delivery', label: 'Sevkiyat' },
  { value: 'manual', label: 'Elle' },
] as const)
export type PlanTrigger = (typeof PlanTriggerOptions)[number]['value']

/** Örnekleme seçenekleri */
export const PlanSamplingOptions = translated([
  { value: 'all', label: 'Tamamı' },
  { value: 'fixed', label: 'Sabit adet' },
  { value: 'percent', label: 'Yüzde' },
  { value: 'aql', label: 'AQL tablosu' },
] as const)
export type PlanSampling = (typeof PlanSamplingOptions)[number]['value']

export interface PlanDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly trigger: PlanTrigger
  readonly productId: string | null
  readonly categoryId: string | null
  readonly supplierId: string | null
  readonly workcenterId: string
  readonly sampling: PlanSampling
  readonly sampleValue: string | null
  readonly aqlTableId: string | null
  readonly blocksShipment: boolean
  readonly inspectorId: string | null
  readonly rejectNotifyId: string | null
  readonly certificateNo: string
  readonly notes: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface PlanInput {
  readonly code: string
  readonly name: string
  readonly trigger: PlanTrigger
  readonly productId?: string
  readonly categoryId?: string
  readonly supplierId?: string
  readonly workcenterId?: string
  readonly sampling: PlanSampling
  readonly sampleValue?: string
  readonly aqlTableId?: string
  readonly blocksShipment?: boolean
  readonly inspectorId?: string
  readonly rejectNotifyId?: string
  readonly certificateNo?: string
  readonly notes?: string
  readonly active?: boolean
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** Satırlarıyla birlikte kayıt */
export interface PlanDetailDto extends PlanDto {
  readonly lines: readonly PlanLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface PlanDocumentInput extends PlanInput {
  readonly lines: readonly PlanLineInput[]
}

/** İzin: quality.plan.read */
export const ListPlans = defineQuery<Record<string, never>, PlanDto[]>('quality.list-plans.v1')
/** İzin: quality.plan.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePlans = defineQuery<{ readonly grid: PageRequest }, PageResult<PlanDto>>('quality.page-plans.v1')
/** İzin: quality.plan.read */
export const GetPlan = defineQuery<{ readonly id: string }, PlanDetailDto>('quality.get-plan.v1')
/** İzin: quality.plan.create */
export const CreatePlan = defineCommand<PlanDocumentInput, PlanDetailDto>('quality.create-plan.v1')
/** İzin: quality.plan.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdatePlan = defineCommand<
  PlanDocumentInput & { readonly id: string; readonly version: number },
  PlanDetailDto
>('quality.update-plan.v1')
/** İzin: quality.plan.delete */
export const DeletePlan = defineCommand<{ readonly id: string }, void>('quality.delete-plan.v1')
/** İzin: quality.plan.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListPlanLinkChoices = defineQuery<
  { readonly source: 'productProduct' | 'productCategory' | 'contactsPartner' | 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('quality.list-plan-link-choices.v1')
/** Kontrol planı ekranında başka modüllerin paneli. */
export const PlanPanel = definePanelSlot<{ readonly planId: string }>(
  'quality.plan-panel'
)
export interface PlanTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: quality.plan.read. Kaydın geçmişi, en yeni önce. */
export const GetPlanTimeline = defineQuery<{ readonly id: string }, PlanTimelineItem[]>('quality.get-plan-timeline.v1')
/** İzin: quality.plan.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetPlanCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'quality.get-plan-custom-fields.v1'
)

/** İzin: quality.plan.create. Yeni planın ayarlardan gelen başlangıç değerleri. */
export const GetPlanDefaults = defineQuery<Record<string, never>, { readonly defaultSampling: PlanSampling; readonly blockShipment: boolean }>('quality.get-plan-defaults.v1')
