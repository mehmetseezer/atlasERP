/** Zaman çizelgesi (Gantt), kapasite ve kârlılık sözleşmeleri. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { MilestoneStatus } from './milestone.ts'
import type { ProjectStatus } from './project.ts'

export interface PlanTaskDto {
  readonly id: string
  readonly number: string
  readonly name: string
  readonly start: string | null
  readonly end: string | null
  readonly done: boolean
  readonly assigneeId: string | null
  /** Yazılan sürenin tahmine oranı; biten görevde 100 */
  readonly progressPercent: number
  /** Öncülü bitmeden başlıyor: bu öncüllerin numaraları */
  readonly conflicts: readonly string[]
}
export interface ProjectPlanDto {
  readonly projectId: string
  readonly tasks: readonly PlanTaskDto[]
  readonly links: ReadonlyArray<{ readonly id: string; readonly fromTaskId: string; readonly toTaskId: string; readonly lagDays: number }>
  readonly milestones: ReadonlyArray<{ readonly id: string; readonly name: string; readonly dueDate: string | null; readonly status: MilestoneStatus }>
}
/** İzin: project.task.read */
export const GetProjectPlan = defineQuery<{ readonly projectId: string }, ProjectPlanDto>('project.get-project-plan.v1')
/** İzin: project.task.update. Öncülü bitmeden başlayan görevleri süreleri korunarak ileri taşır; geriye çekmez. */
export const ShiftProjectPlan = defineCommand<{ readonly projectId: string }, { readonly moved: number }>('project.shift-project-plan.v1')

export interface CapacityWeekDto {
  /** Haftanın pazartesisi */
  readonly from: string
  readonly capacity: string
  readonly load: string
  /** Kapasite sıfırsa null */
  readonly percent: number | null
  readonly leaveDays: number
}
export interface CapacityDto {
  readonly weeks: readonly string[]
  readonly rows: ReadonlyArray<{ readonly userId: string; readonly openTasks: number; readonly weeks: readonly CapacityWeekDto[] }>
  /** Sorumlusu olmayan açık görev */
  readonly unassigned: number
  /** Tahmini süresi girilmemiş açık görev; doluluğa katılmaz */
  readonly unestimated: number
}
/** İzin: project.capacity.read. Tarihin haftasından başlayarak dört hafta; tarih boşsa bu hafta. */
export const GetCapacity = defineQuery<{ readonly date?: string }, CapacityDto>('project.get-capacity.v1')

export interface ProfitabilityDto {
  readonly projectId: string
  readonly code: string
  readonly name: string
  readonly status: ProjectStatus
  readonly currencyCode: string
  readonly contractAmount: string | null
  /** Faturalanan; siparişten açılan projede satıştan okunur, okunamıyorsa null */
  readonly revenue: string | null
  readonly timeCost: string
  readonly expenseCost: string
  readonly cost: string
  readonly profit: string | null
  /** Kârın gelire oranı, tek ondalık; gelir yoksa null */
  readonly marginPercent: string | null
  readonly budgetAmount: string | null
  readonly remainingBudget: string | null
  /** Faturalanmamış iş */
  readonly unbilledAmount: string
  /** Saatlik maliyeti girilmemiş süre; maliyete katılmaz */
  readonly unratedHours: string
}
/** İzin: project.cost.read */
export const ListProfitability = defineQuery<{ readonly projectId?: string }, ProfitabilityDto[]>('project.list-profitability.v1')
