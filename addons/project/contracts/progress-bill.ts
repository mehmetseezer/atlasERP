/** Hakedişler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface ProgressBillDto {
  readonly id: string
  readonly number: string
  readonly projectId: string
  readonly periodEnd: string
  readonly progressPercent: string
  readonly contractAmount: string | null
  readonly cumulativeAmount: string | null
  readonly previousAmount: string | null
  readonly thisAmount: string | null
  readonly invoiceId: string
  readonly notes: string
  readonly status: ProgressBillStatus
  /** Bekleyen onay talebi (base) */
  readonly approvalRequestId: string | null
  /** Son onay reddedildiyse ya da geri çekildiyse nedeni */
  readonly approvalNote: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ProgressBillInput {
  readonly projectId: string
  readonly periodEnd: string
  readonly progressPercent: string
  readonly notes?: string
}

/** İzin: project.progress-bill.read */
export const ListProgressBills = defineQuery<Record<string, never>, ProgressBillDto[]>('project.list-progress-bills.v1')
/** İzin: project.progress-bill.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageProgressBills = defineQuery<{ readonly grid: PageRequest }, PageResult<ProgressBillDto>>('project.page-progress-bills.v1')
/** İzin: project.progress-bill.read */
export const GetProgressBill = defineQuery<{ readonly id: string }, ProgressBillDto>('project.get-progress-bill.v1')
/** İzin: project.progress-bill.create */
export const CreateProgressBill = defineCommand<ProgressBillInput, ProgressBillDto>('project.create-progress-bill.v1')
/** İzin: project.progress-bill.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateProgressBill = defineCommand<
  ProgressBillInput & { readonly id: string; readonly version: number },
  ProgressBillDto
>('project.update-progress-bill.v1')
/** İzin: project.progress-bill.delete */
export const DeleteProgressBill = defineCommand<{ readonly id: string }, void>('project.delete-progress-bill.v1')

export type ProgressBillStatus = 'draft' | 'pending_approval' | 'approved' | 'invoiced'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ProgressBillMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'pending_approval', label: 'Onay bekliyor', tone: 'warning', aside: true },
    { id: 'approved', label: 'Onaylandı', tone: 'info' },
    { id: 'invoiced', label: 'Faturalandı', tone: 'success' },
  ],
  transitions: [
    { id: 'approve', label: 'Onayla', from: ['draft'], to: 'approved', group: 'Onay' },
    { id: 'reopen', label: 'Taslağa al', from: ['approved', 'pending_approval'], to: 'draft', group: 'Onay' },
    { id: 'invoice', label: 'Faturala', from: ['approved'], to: 'invoiced', group: 'Fatura' },
  ],
} as const satisfies {
  initial: ProgressBillStatus
  states: ReadonlyArray<{ id: ProgressBillStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ProgressBillStatus[]; to: ProgressBillStatus; group: string }>
})

/** İzin: project.progress-bill.approve. Onayla: draft → approved */
export const ApproveProgressBill = defineCommand<{ readonly id: string; readonly version: number }, ProgressBillDto>(
  'project.approve-progress-bill.v1'
)

/** İzin: project.progress-bill.reopen. Taslağa al: approved | pending_approval → draft */
export const ReopenProgressBill = defineCommand<{ readonly id: string; readonly version: number }, ProgressBillDto>(
  'project.reopen-progress-bill.v1'
)

/** İzin: project.progress-bill.invoice. Faturala: approved → invoiced */
export const InvoiceProgressBill = defineCommand<{ readonly id: string; readonly version: number }, ProgressBillDto>(
  'project.invoice-progress-bill.v1'
)
export interface ProgressBillTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: project.progress-bill.read. Kaydın geçmişi, en yeni önce. */
export const GetProgressBillTimeline = defineQuery<{ readonly id: string }, ProgressBillTimelineItem[]>('project.get-progress-bill-timeline.v1')
