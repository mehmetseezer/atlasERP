/** Kilometre taşları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface MilestoneDto {
  readonly id: string
  readonly projectId: string
  readonly name: string
  readonly dueDate: string | null
  readonly amount: string | null
  readonly taskId: string | null
  readonly reachedOn: string | null
  readonly invoiceId: string
  readonly notes: string
  readonly status: MilestoneStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MilestoneInput {
  readonly projectId: string
  readonly name: string
  readonly dueDate?: string
  readonly amount?: string
  readonly taskId?: string
  readonly notes?: string
}

/** İzin: project.milestone.read */
export const ListMilestones = defineQuery<Record<string, never>, MilestoneDto[]>('project.list-milestones.v1')
/** İzin: project.milestone.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageMilestones = defineQuery<{ readonly grid: PageRequest }, PageResult<MilestoneDto>>('project.page-milestones.v1')
/** İzin: project.milestone.read */
export const GetMilestone = defineQuery<{ readonly id: string }, MilestoneDto>('project.get-milestone.v1')
/** İzin: project.milestone.create */
export const CreateMilestone = defineCommand<MilestoneInput, MilestoneDto>('project.create-milestone.v1')
/** İzin: project.milestone.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateMilestone = defineCommand<
  MilestoneInput & { readonly id: string; readonly version: number },
  MilestoneDto
>('project.update-milestone.v1')
/** İzin: project.milestone.delete */
export const DeleteMilestone = defineCommand<{ readonly id: string }, void>('project.delete-milestone.v1')

export type MilestoneStatus = 'planned' | 'reached' | 'invoiced'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const MilestoneMachine = translated({
  initial: 'planned',
  states: [
    { id: 'planned', label: 'Planlandı' },
    { id: 'reached', label: 'Ulaşıldı', tone: 'info' },
    { id: 'invoiced', label: 'Faturalandı', tone: 'success' },
  ],
  transitions: [
    { id: 'reach', label: 'Ulaşıldı', from: ['planned'], to: 'reached', group: 'Süreç' },
    { id: 'reopen', label: 'Geri al', from: ['reached'], to: 'planned', group: 'Süreç' },
    { id: 'invoice', label: 'Faturala', from: ['reached'], to: 'invoiced', group: 'Fatura' },
  ],
} as const satisfies {
  initial: MilestoneStatus
  states: ReadonlyArray<{ id: MilestoneStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly MilestoneStatus[]; to: MilestoneStatus; group: string }>
})

/** İzin: project.milestone.reach. Ulaşıldı: planned → reached */
export const ReachMilestone = defineCommand<{ readonly id: string; readonly version: number }, MilestoneDto>(
  'project.reach-milestone.v1'
)

/** İzin: project.milestone.reopen. Geri al: reached → planned */
export const ReopenMilestone = defineCommand<{ readonly id: string; readonly version: number }, MilestoneDto>(
  'project.reopen-milestone.v1'
)

/** İzin: project.milestone.invoice. Faturala: reached → invoiced */
export const InvoiceMilestone = defineCommand<{ readonly id: string; readonly version: number }, MilestoneDto>(
  'project.invoice-milestone.v1'
)
export interface MilestoneTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: project.milestone.read. Kaydın geçmişi, en yeni önce. */
export const GetMilestoneTimeline = defineQuery<{ readonly id: string }, MilestoneTimelineItem[]>('project.get-milestone-timeline.v1')
