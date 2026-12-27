/** Masraf talepleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'
import type { ExpenseLineDto, ExpenseLineInput } from './expense-line.ts'

export interface ExpenseDto {
  readonly id: string
  readonly number: string
  readonly employeeId: string
  readonly subject: string
  readonly approverUserId: string | null
  readonly rejectReason: string
  readonly paymentNo: string
  readonly notes: string
  readonly status: ExpenseStatus
  /** Bekleyen onay talebi (base) */
  readonly approvalRequestId: string | null
  /** Son onay reddedildiyse ya da geri çekildiyse nedeni */
  readonly approvalNote: string
  /** KDV toplamı */
  readonly taxAmountTotal: string
  /** Toplam */
  readonly amountTotal: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ExpenseInput {
  readonly employeeId: string
  readonly subject: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** Satırlarıyla birlikte kayıt */
export interface ExpenseDetailDto extends ExpenseDto {
  readonly lines: readonly ExpenseLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface ExpenseDocumentInput extends ExpenseInput {
  readonly lines: readonly ExpenseLineInput[]
}

/** İzin: hr.expense.read */
export const ListExpenses = defineQuery<Record<string, never>, ExpenseDto[]>('hr.list-expenses.v1')
/** İzin: hr.expense.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageExpenses = defineQuery<{ readonly grid: PageRequest }, PageResult<ExpenseDto>>('hr.page-expenses.v1')
/** İzin: hr.expense.read */
export const GetExpense = defineQuery<{ readonly id: string }, ExpenseDetailDto>('hr.get-expense.v1')
/** İzin: hr.expense.create */
export const CreateExpense = defineCommand<ExpenseDocumentInput, ExpenseDetailDto>('hr.create-expense.v1')
/** İzin: hr.expense.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateExpense = defineCommand<
  ExpenseDocumentInput & { readonly id: string; readonly version: number },
  ExpenseDetailDto
>('hr.update-expense.v1')
/** İzin: hr.expense.delete */
export const DeleteExpense = defineCommand<{ readonly id: string }, void>('hr.delete-expense.v1')

export type ExpenseStatus = 'draft' | 'submitted' | 'pending_approval' | 'approved' | 'paid' | 'rejected' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ExpenseMachine = translated({
  initial: 'draft',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['draft', 'rejected'],
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'submitted', label: 'Yönetici onayında', tone: 'warning' },
    { id: 'pending_approval', label: 'Onay bekliyor', tone: 'warning', aside: true },
    { id: 'approved', label: 'Onaylandı', tone: 'success' },
    { id: 'paid', label: 'Ödendi', tone: 'success' },
    { id: 'rejected', label: 'Reddedildi', tone: 'danger', aside: true },
    { id: 'cancelled', label: 'İptal', aside: true },
  ],
  transitions: [
    { id: 'submit', label: 'Onaya gönder', from: ['draft', 'rejected'], to: 'submitted', group: 'Süreç', requireLines: true },
    { id: 'approve', label: 'Onayla', from: ['submitted'], to: 'approved', group: 'Onay', requireLines: false },
    { id: 'reject', label: 'Reddet', from: ['submitted'], to: 'rejected', group: 'Onay', requireLines: false },
    { id: 'pay', label: 'Ödendi olarak işaretle', from: ['approved'], to: 'paid', group: 'Ödeme', requireLines: false },
    { id: 'cancel', label: 'İptal et', from: ['draft', 'submitted', 'pending_approval', 'approved'], to: 'cancelled', group: 'Süreç', requireLines: false },
  ],
} as const satisfies {
  initial: ExpenseStatus
  editable: readonly ExpenseStatus[]
  states: ReadonlyArray<{ id: ExpenseStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ExpenseStatus[]; to: ExpenseStatus; group: string; requireLines: boolean }>
})

/** İzin: hr.expense.submit. Onaya gönder: draft | rejected → submitted */
export const SubmitExpense = defineCommand<{ readonly id: string; readonly version: number }, ExpenseDetailDto>(
  'hr.submit-expense.v1'
)

/** İzin: hr.expense.approve. Onayla: submitted → approved */
export const ApproveExpense = defineCommand<{ readonly id: string; readonly version: number }, ExpenseDetailDto>(
  'hr.approve-expense.v1'
)

/** İzin: hr.expense.reject. Reddet: submitted → rejected */
export const RejectExpense = defineCommand<{ readonly id: string; readonly version: number; readonly rejectReason: string }, ExpenseDetailDto>(
  'hr.reject-expense.v1'
)

/** İzin: hr.expense.pay. Ödendi olarak işaretle: approved → paid */
export const PayExpense = defineCommand<{ readonly id: string; readonly version: number }, ExpenseDetailDto>(
  'hr.pay-expense.v1'
)

/** İzin: hr.expense.cancel. İptal et: draft | submitted | pending_approval | approved → cancelled */
export const CancelExpense = defineCommand<{ readonly id: string; readonly version: number }, ExpenseDetailDto>(
  'hr.cancel-expense.v1'
)
/** İzin: hr.expense.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListExpenseLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('hr.list-expense-link-choices.v1')
export interface ExpenseTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: hr.expense.read. Kaydın geçmişi, en yeni önce. */
export const GetExpenseTimeline = defineQuery<{ readonly id: string }, ExpenseTimelineItem[]>('hr.get-expense-timeline.v1')
/** İzin: hr.expense.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetExpenseCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'hr.get-expense-custom-fields.v1'
)
