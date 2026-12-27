/** Amortisman çalıştırmaları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone } from '@atlas/sdk'

export interface DepreciationRunDto {
  readonly id: string
  readonly number: string
  readonly period: string
  readonly total: string | null
  readonly notes: string
  readonly status: DepreciationRunStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DepreciationRunInput {
  /** YYYY-AA */
  readonly period: string
  readonly notes?: string
}

/** İzin: assets.depreciation-run.read */
export const ListDepreciationRuns = defineQuery<Record<string, never>, DepreciationRunDto[]>('assets.list-depreciation-runs.v1')
/** İzin: assets.depreciation-run.read */
export const GetDepreciationRun = defineQuery<{ readonly id: string }, DepreciationRunDto>('assets.get-depreciation-run.v1')
/** İzin: assets.depreciation-run.create */
export const CreateDepreciationRun = defineCommand<DepreciationRunInput, DepreciationRunDto>('assets.create-depreciation-run.v1')
/** İzin: assets.depreciation-run.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateDepreciationRun = defineCommand<
  DepreciationRunInput & { readonly id: string; readonly version: number },
  DepreciationRunDto
>('assets.update-depreciation-run.v1')
/** İzin: assets.depreciation-run.delete */
export const DeleteDepreciationRun = defineCommand<{ readonly id: string }, void>('assets.delete-depreciation-run.v1')

export type DepreciationRunStatus = 'draft' | 'posted'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const DepreciationRunMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'posted', label: 'Kesinleşti', tone: 'success' },
  ],
  transitions: [
    { id: 'post', label: 'Kesinleştir', from: ['draft'], to: 'posted', group: 'Süreç' },
  ],
} as const satisfies {
  initial: DepreciationRunStatus
  states: ReadonlyArray<{ id: DepreciationRunStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly DepreciationRunStatus[]; to: DepreciationRunStatus; group: string }>
})

/** İzin: assets.depreciation-run.post. Kesinleştir: draft → posted */
export const PostDepreciationRun = defineCommand<{ readonly id: string; readonly version: number }, DepreciationRunDto>(
  'assets.post-depreciation-run.v1'
)
export interface DepreciationRunLineDto {
  readonly assetId: string
  readonly code: string
  readonly name: string
  readonly amount: string
}
/** İzin: assets.depreciation-run.read. Kesinleşmiş çalıştırmanın satırları; taslakta kesinleşecek olanlar. */
export const GetDepreciationRunLines = defineQuery<{ readonly id: string }, DepreciationRunLineDto[]>(
  'assets.get-depreciation-run-lines.v1'
)
export interface DepreciationRunTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: assets.depreciation-run.read. Kaydın geçmişi, en yeni önce. */
export const GetDepreciationRunTimeline = defineQuery<{ readonly id: string }, DepreciationRunTimelineItem[]>('assets.get-depreciation-run-timeline.v1')
