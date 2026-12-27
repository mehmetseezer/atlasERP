/** Yeniden değerlemeler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface RevaluationDto {
  readonly id: string
  readonly number: string
  readonly period: string
  readonly rate: string
  readonly classId: string | null
  readonly costIncrease: string | null
  readonly accumulatedIncrease: string | null
  readonly notes: string
  readonly status: RevaluationStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface RevaluationInput {
  readonly period: string
  readonly rate: string
  readonly classId?: string
  readonly notes?: string
}

/** İzin: assets.revaluation.read */
export const ListRevaluations = defineQuery<Record<string, never>, RevaluationDto[]>('assets.list-revaluations.v1')
/** İzin: assets.revaluation.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageRevaluations = defineQuery<{ readonly grid: PageRequest }, PageResult<RevaluationDto>>('assets.page-revaluations.v1')
/** İzin: assets.revaluation.read */
export const GetRevaluation = defineQuery<{ readonly id: string }, RevaluationDto>('assets.get-revaluation.v1')
/** İzin: assets.revaluation.create */
export const CreateRevaluation = defineCommand<RevaluationInput, RevaluationDto>('assets.create-revaluation.v1')
/** İzin: assets.revaluation.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateRevaluation = defineCommand<
  RevaluationInput & { readonly id: string; readonly version: number },
  RevaluationDto
>('assets.update-revaluation.v1')
/** İzin: assets.revaluation.delete */
export const DeleteRevaluation = defineCommand<{ readonly id: string }, void>('assets.delete-revaluation.v1')

export type RevaluationStatus = 'draft' | 'posted'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const RevaluationMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'posted', label: 'Kesinleşti', tone: 'success' },
  ],
  transitions: [
    { id: 'post', label: 'Kesinleştir', from: ['draft'], to: 'posted', group: 'Süreç' },
  ],
} as const satisfies {
  initial: RevaluationStatus
  states: ReadonlyArray<{ id: RevaluationStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly RevaluationStatus[]; to: RevaluationStatus; group: string }>
})

/** İzin: assets.revaluation.post. Kesinleştir: draft → posted */
export const PostRevaluation = defineCommand<{ readonly id: string; readonly version: number }, RevaluationDto>(
  'assets.post-revaluation.v1'
)
/** Yeniden değerleme ekranında başka modüllerin paneli. */
export const RevaluationPanel = definePanelSlot<{ readonly revaluationId: string; readonly status: string }>(
  'assets.revaluation-panel'
)
export interface RevaluationTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: assets.revaluation.read. Kaydın geçmişi, en yeni önce. */
export const GetRevaluationTimeline = defineQuery<{ readonly id: string }, RevaluationTimelineItem[]>('assets.get-revaluation-timeline.v1')
