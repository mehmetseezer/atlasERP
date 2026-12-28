/** Projenin durumu: ilerleme, dikkat isteyen konular ve sözleşme bedelinin faturalanma hâli. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { ProjectBudgetDto } from './budget.ts'

export type ProjectSetupStep = 'team' | 'tasks' | 'budget' | 'billing'
export type ProjectSignalCode =
  | 'overdue'
  | 'tasks-late'
  | 'milestones-late'
  | 'budget-over'
  | 'budget-alert'
  | 'behind'
  | 'time-waiting'
  | 'ready-to-invoice'
  | 'rate-missing'
  | 'tasks-unassigned'
  | 'tasks-unplanned'
  | 'milestones-unplanned'
  | 'ready-to-close'

export interface ProjectHealthDto {
  readonly projectId: string
  /** good: sorun yok · risk: yakında sorun olur · critical: gecikti ya da bütçeyi aştı */
  readonly level: 'good' | 'risk' | 'critical'
  readonly signals: ReadonlyArray<{ readonly code: ProjectSignalCode; readonly tone: 'danger' | 'warning' | 'info' }>
  /** Hazırlıktaki projenin adımları */
  readonly setup: ReadonlyArray<{ readonly id: ProjectSetupStep; readonly done: boolean }>
  readonly members: number
  readonly tasks: { readonly total: number; readonly done: number; readonly late: number; readonly unassigned: number; readonly unplanned: number }
  /** Biten işin oranı; görev yoksa null */
  readonly progressPercent: number | null
  /** Proje süresinin geçen kısmı; tarih yoksa null */
  readonly elapsedPercent: number | null
  /** Onay bekleyen zaman kaydı sayısı */
  readonly waitingTime: number
  /** Onaya gönderilmemiş zaman kaydı sayısı */
  readonly draftTime: number
  readonly lateMilestones: number
  readonly nextMilestone: { readonly id: string; readonly name: string; readonly dueDate: string | null } | null
  readonly budget: ProjectBudgetDto
  /** Sabit fiyat ve hakediş projelerinde, bedel girilmişse */
  readonly contract: {
    readonly amount: string
    readonly invoiced: string
    /** Ulaşılan kilometre taşı ya da onaylı hakediş */
    readonly ready: string
    readonly remaining: string
    /** Kilometre taşına bağlanmayan kısım; hakedişte "0" */
    readonly unplanned: string
  } | null
}
/** İzin: project.project.read. `ids` verilmezse görülebilen bütün projeler. */
export const ListProjectHealth = defineQuery<{ readonly ids?: readonly string[] }, ProjectHealthDto[]>('project.list-project-health.v1')

/**
 * İzin: project.task.create. Başka projenin planını görevi olmayan projeye kopyalar: görevler, bağımlılıklar ve
 * kilometre taşları. Tarihler iki projenin başlangıcı arasındaki fark kadar kayar; durum ve zaman kaydı kopyalanmaz.
 */
export const CopyProjectPlan = defineCommand<
  { readonly fromProjectId: string; readonly toProjectId: string; readonly team?: boolean },
  { readonly tasks: number; readonly milestones: number; readonly members: number }
>('project.copy-project-plan.v1')
