/** Bakım planları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'
import type { PlanLineDto, PlanLineInput } from './plan-line.ts'

/** Tetikleyici seçenekleri */
export const PlanBasisOptions = translated([
  { value: 'calendar', label: 'Takvim' },
  { value: 'meter', label: 'Sayaç' },
] as const)
export type PlanBasis = (typeof PlanBasisOptions)[number]['value']

/** Aralık birimi seçenekleri */
export const PlanIntervalUnitOptions = translated([
  { value: 'day', label: 'Gün' },
  { value: 'week', label: 'Hafta' },
  { value: 'month', label: 'Ay' },
  { value: 'year', label: 'Yıl' },
] as const)
export type PlanIntervalUnit = (typeof PlanIntervalUnitOptions)[number]['value']

/** Öncelik seçenekleri */
export const PlanPriorityOptions = translated([
  { value: 'low', label: 'Düşük' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Yüksek' },
  { value: 'urgent', label: 'Acil' },
] as const)
export type PlanPriority = (typeof PlanPriorityOptions)[number]['value']

export interface PlanDto {
  readonly id: string
  readonly name: string
  readonly equipmentId: string
  readonly basis: PlanBasis
  readonly intervalCount: number | null
  readonly intervalUnit: PlanIntervalUnit | null
  readonly nextDueOn: string | null
  readonly meterId: string | null
  readonly meterInterval: string | null
  readonly nextDueMeter: string | null
  readonly checklistId: string | null
  readonly teamId: string | null
  readonly technicianId: string | null
  readonly priority: PlanPriority
  readonly estimatedMinutes: number | null
  readonly stopsEquipment: boolean
  readonly lastDoneOn: string | null
  readonly lastDoneMeter: string | null
  readonly notes: string
  readonly status: PlanStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface PlanInput {
  readonly name: string
  readonly equipmentId: string
  readonly basis: PlanBasis
  readonly intervalCount?: number
  readonly intervalUnit?: PlanIntervalUnit
  readonly nextDueOn?: string
  readonly meterId?: string
  readonly meterInterval?: string
  readonly nextDueMeter?: string
  readonly checklistId?: string
  readonly teamId?: string
  readonly technicianId?: string
  readonly priority: PlanPriority
  readonly estimatedMinutes?: number
  readonly stopsEquipment?: boolean
  readonly notes?: string
}

/** Satırlarıyla birlikte kayıt */
export interface PlanDetailDto extends PlanDto {
  readonly lines: readonly PlanLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface PlanDocumentInput extends PlanInput {
  readonly lines: readonly PlanLineInput[]
}

/** İzin: maintenance.plan.read */
export const ListPlans = defineQuery<Record<string, never>, PlanDto[]>('maintenance.list-plans.v1')
/** İzin: maintenance.plan.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePlans = defineQuery<{ readonly grid: PageRequest }, PageResult<PlanDto>>('maintenance.page-plans.v1')
/** İzin: maintenance.plan.read */
export const GetPlan = defineQuery<{ readonly id: string }, PlanDetailDto>('maintenance.get-plan.v1')
/** İzin: maintenance.plan.create */
export const CreatePlan = defineCommand<PlanDocumentInput, PlanDetailDto>('maintenance.create-plan.v1')
/** İzin: maintenance.plan.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdatePlan = defineCommand<
  PlanDocumentInput & { readonly id: string; readonly version: number },
  PlanDetailDto
>('maintenance.update-plan.v1')
/** İzin: maintenance.plan.delete */
export const DeletePlan = defineCommand<{ readonly id: string }, void>('maintenance.delete-plan.v1')

export type PlanStatus = 'active' | 'paused'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const PlanMachine = translated({
  initial: 'active',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['active', 'paused'],
  states: [
    { id: 'active', label: 'Etkin', tone: 'success' },
    { id: 'paused', label: 'Durduruldu', tone: 'warning', aside: true },
  ],
  transitions: [
    { id: 'pause', label: 'Durdur', from: ['active'], to: 'paused', group: 'Süreç', requireLines: false },
    { id: 'resume', label: 'Yeniden başlat', from: ['paused'], to: 'active', group: 'Süreç', requireLines: false },
  ],
} as const satisfies {
  initial: PlanStatus
  editable: readonly PlanStatus[]
  states: ReadonlyArray<{ id: PlanStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly PlanStatus[]; to: PlanStatus; group: string; requireLines: boolean }>
})

/** İzin: maintenance.plan.pause. Durdur: active → paused */
export const PausePlan = defineCommand<{ readonly id: string; readonly version: number }, PlanDetailDto>(
  'maintenance.pause-plan.v1'
)

/** İzin: maintenance.plan.resume. Yeniden başlat: paused → active */
export const ResumePlan = defineCommand<{ readonly id: string; readonly version: number }, PlanDetailDto>(
  'maintenance.resume-plan.v1'
)
/** İzin: maintenance.plan.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListPlanLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('maintenance.list-plan-link-choices.v1')
/** Bakım planı ekranında başka modüllerin paneli. */
export const PlanPanel = definePanelSlot<{ readonly planId: string; readonly status: string }>(
  'maintenance.plan-panel'
)
export interface PlanTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: maintenance.plan.read. Kaydın geçmişi, en yeni önce. */
export const GetPlanTimeline = defineQuery<{ readonly id: string }, PlanTimelineItem[]>('maintenance.get-plan-timeline.v1')

export interface PlanRunDto {
  /** Açılan iş emirlerinin numaraları */
  readonly opened: readonly string[]
}
/** İzin: maintenance.plan.run. Günü ya da eşiği gelen planların iş emirlerini açar (zamanlanmış iş de bunu çalıştırır). */
export const RunPlans = defineCommand<Record<string, never>, PlanRunDto>('maintenance.run-plans.v1')
