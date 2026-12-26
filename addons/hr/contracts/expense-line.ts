/** Masraf talebi satırı sözleşmeleri (üreten: atlas make:entity). */

export interface ExpenseLineDto {
  readonly id: string
  readonly sequence: number
  readonly spentOn: string
  readonly categoryId: string
  readonly description: string
  readonly receiptNo: string
  readonly taxAmount: string | null
  readonly amount: string
}

export interface ExpenseLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly spentOn: string
  readonly categoryId: string
  readonly description?: string
  readonly receiptNo?: string
  readonly taxAmount?: string
  readonly amount: string
}
