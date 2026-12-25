/** Planlama tahtası (ADR-0018): iş merkezi × gün; operasyonların günleri her okumada hesaplanır. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { OperationStatus } from './production.ts'
import type { WorkOrderDto, WorkOrderStatus } from './work-order.ts'

/** Tahtada bir operasyon */
export interface PlannedOperationDto {
  readonly workOrderId: string
  readonly number: string
  readonly version: number
  readonly variantId: string
  readonly orderStatus: WorkOrderStatus
  readonly sequence: number
  readonly name: string
  readonly workcenterId: string
  /** Planlanan iş emrinde `pending` */
  readonly status: OperationStatus
  /** Başlangıç günü sabitlenmiş */
  readonly pinned: boolean
  /** Başlamamış iç operasyon taşınabilir */
  readonly movable: boolean
  /** Gün gün kalan süre (dakika, ölçek 2); fasonda sıfır */
  readonly days: ReadonlyArray<{ readonly date: string; readonly minutes: string }>
  readonly warnings: ReadonlyArray<'late' | 'stopped' | 'pushed' | 'missing'>
}
export interface BoardWorkcenterDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly status: string
  readonly subcontract: boolean
  /** Günlük yük ve kapasite (dakika, ölçek 2), `days` sırasıyla */
  readonly days: ReadonlyArray<{ readonly date: string; readonly load: string; readonly capacity: string; readonly over: boolean }>
}
export interface PlanningBoardDto {
  readonly today: string
  readonly days: readonly string[]
  readonly workcenters: readonly BoardWorkcenterDto[]
  readonly operations: readonly PlannedOperationDto[]
  /** Başlangıcı ve termini olmayan iş emirleri tahtaya yerleşmez */
  readonly undated: readonly WorkOrderDto[]
  /** Resmî tatiller hesaba katıldı: hr kurulu ve okuma izni var */
  readonly holidaysKnown: boolean
}
/** İzin: manufacturing.work-order.read. `from` boşsa bugün; en çok 42 gün. */
export const GetPlanningBoard = defineQuery<{ readonly from?: string; readonly days?: number }, PlanningBoardDto>('manufacturing.get-planning-board.v1')

export interface ScheduleOperationInput {
  readonly workOrderId: string
  /** İş emrinin sürümü */
  readonly version: number
  readonly sequence: number
  /** Boşsa sabitleme kalkar */
  readonly startDate?: string
  /** Boşsa iş merkezi değişmez */
  readonly workcenterId?: string
}
/** İzin: manufacturing.work-order.schedule. Başlamamış operasyonu güne sabitler, istenirse başka iş merkezine alır. */
export const ScheduleOperation = defineCommand<ScheduleOperationInput, WorkOrderDto>('manufacturing.schedule-operation.v1')
