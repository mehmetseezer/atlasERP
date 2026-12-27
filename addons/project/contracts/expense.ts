/** Proje masrafları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface ExpenseDto {
  readonly id: string
  readonly projectId: string
  readonly spentOn: string
  readonly description: string
  readonly documentNo: string
  readonly amount: string
  readonly billable: boolean
  readonly markup: string | null
  readonly invoiceId: string
  readonly notes: string
  readonly status: ExpenseStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ExpenseInput {
  readonly projectId: string
  readonly spentOn: string
  readonly description: string
  readonly documentNo?: string
  readonly amount: string
  readonly billable?: boolean
  readonly markup?: string
  readonly notes?: string
}

/** İzin: project.expense.read */
export const ListExpenses = defineQuery<Record<string, never>, ExpenseDto[]>('project.list-expenses.v1')
/** İzin: project.expense.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageExpenses = defineQuery<{ readonly grid: PageRequest }, PageResult<ExpenseDto>>('project.page-expenses.v1')
/** İzin: project.expense.read */
export const GetExpense = defineQuery<{ readonly id: string }, ExpenseDto>('project.get-expense.v1')
/** İzin: project.expense.create */
export const CreateExpense = defineCommand<ExpenseInput, ExpenseDto>('project.create-expense.v1')
/** İzin: project.expense.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateExpense = defineCommand<
  ExpenseInput & { readonly id: string; readonly version: number },
  ExpenseDto
>('project.update-expense.v1')
/** İzin: project.expense.delete */
export const DeleteExpense = defineCommand<{ readonly id: string }, void>('project.delete-expense.v1')

export type ExpenseStatus = 'draft' | 'approved' | 'invoiced'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ExpenseMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'approved', label: 'Onaylandı', tone: 'info' },
    { id: 'invoiced', label: 'Faturalandı', tone: 'success' },
  ],
  transitions: [
    { id: 'approve', label: 'Onayla', from: ['draft'], to: 'approved', group: 'Onay' },
    { id: 'reopen', label: 'Taslağa al', from: ['approved'], to: 'draft', group: 'Onay' },
    { id: 'invoice', label: 'Faturala', from: ['approved'], to: 'invoiced', group: 'Fatura' },
  ],
} as const satisfies {
  initial: ExpenseStatus
  states: ReadonlyArray<{ id: ExpenseStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ExpenseStatus[]; to: ExpenseStatus; group: string }>
})

/** İzin: project.expense.approve. Onayla: draft → approved */
export const ApproveExpense = defineCommand<{ readonly id: string; readonly version: number }, ExpenseDto>(
  'project.approve-expense.v1'
)

/** İzin: project.expense.reopen. Taslağa al: approved → draft */
export const ReopenExpense = defineCommand<{ readonly id: string; readonly version: number }, ExpenseDto>(
  'project.reopen-expense.v1'
)

/** İzin: project.expense.invoice. Faturala: approved → invoiced */
export const InvoiceExpense = defineCommand<{ readonly id: string; readonly version: number }, ExpenseDto>(
  'project.invoice-expense.v1'
)
export interface ExpenseTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: project.expense.read. Kaydın geçmişi, en yeni önce. */
export const GetExpenseTimeline = defineQuery<{ readonly id: string }, ExpenseTimelineItem[]>('project.get-expense-timeline.v1')
