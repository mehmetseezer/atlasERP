/** Masraf türleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface ExpenseCategoryDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly receiptRequired: boolean
  readonly dailyLimit: string | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ExpenseCategoryInput {
  readonly code: string
  readonly name: string
  readonly receiptRequired?: boolean
  readonly dailyLimit?: string
  readonly active?: boolean
}

/** İzin: hr.expense-category.read */
export const ListExpenseCategories = defineQuery<Record<string, never>, ExpenseCategoryDto[]>('hr.list-expense-categories.v1')
/** İzin: hr.expense-category.read */
export const GetExpenseCategory = defineQuery<{ readonly id: string }, ExpenseCategoryDto>('hr.get-expense-category.v1')
/** İzin: hr.expense-category.create */
export const CreateExpenseCategory = defineCommand<ExpenseCategoryInput, ExpenseCategoryDto>('hr.create-expense-category.v1')
/** İzin: hr.expense-category.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateExpenseCategory = defineCommand<
  ExpenseCategoryInput & { readonly id: string; readonly version: number },
  ExpenseCategoryDto
>('hr.update-expense-category.v1')
/** İzin: hr.expense-category.delete */
export const DeleteExpenseCategory = defineCommand<{ readonly id: string }, void>('hr.delete-expense-category.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultExpenseCategories: readonly ExpenseCategoryInput[] = translated([
  { code: 'YOL', name: 'Ulaşım', receiptRequired: true, active: true },
  { code: 'YEMEK', name: 'Yemek', receiptRequired: true, active: true },
  { code: 'KONAKLAMA', name: 'Konaklama', receiptRequired: true, active: true },
  { code: 'YAKIT', name: 'Yakıt', receiptRequired: true, active: true },
  { code: 'TEMSIL', name: 'Temsil ve ağırlama', receiptRequired: true, active: true },
  { code: 'KIRTASIYE', name: 'Kırtasiye', receiptRequired: true, active: true },
  { code: 'DIGER', name: 'Diğer', receiptRequired: false, active: true },
])
/** İzin: hr.expense-category.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultExpenseCategories = defineCommand<Record<string, never>, { readonly added: number }>('hr.load-default-expense-categories.v1')
