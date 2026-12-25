/** Bütçe takibi sözleşmesi. */
import { defineQuery } from '@atlas/sdk'
import type { ProjectStatus } from './project.ts'

/** Kullanılan süre ve maliyet onaylı kayıtlardan gelir. Maliyet alanları `project.cost.read` izni yoksa null döner. */
export interface ProjectBudgetDto {
  readonly projectId: string
  readonly code: string
  readonly name: string
  readonly status: ProjectStatus
  readonly currencyCode: string
  readonly budgetHours: string | null
  readonly usedHours: string
  /** Onay bekleyen süre; kullanılana dahil değildir */
  readonly pendingHours: string
  readonly hoursPercent: number | null
  readonly budgetAmount: string | null
  readonly cost: string | null
  readonly amountPercent: number | null
  /** Ayarlardaki bütçe uyarısı yüzdesi; 0 ise uyarı yok */
  readonly alertPercent: number
  /** Saatlik maliyeti girilmemiş süre; maliyete katılmaz */
  readonly unratedHours: string | null
  readonly invoicedAmount: string
  /** Faturalanmamış iş: onaylı, faturalanabilir ve faturası açılmamış süre */
  readonly unbilledHours: string
  readonly unbilledAmount: string
}

/** İzin: project.project.read */
export const ListProjectBudgets = defineQuery<{ readonly projectId?: string }, ProjectBudgetDto[]>('project.list-project-budgets.v1')
