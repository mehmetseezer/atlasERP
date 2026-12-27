/**
 * Masraf talepleri: belge satırlarının okunması, doğrulanması ve saklanması (üreten: atlas make:entity).
 * Hesap ve belge kuralları domain/expense.ts içindedir.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type ScopedTable } from '@atlas/sdk'
import { type ExpenseLineDto, type ExpenseLineInput } from '../contracts/index.ts'
import { expenseTotals } from '../domain/expense.ts'

export type ExpenseLineRow = {
  id: string
  company_id: string
  expense_id: string
  sequence: number
  spent_on: string
  category_id: string
  description: string
  receipt_no: string
  tax_amount: string | null
  amount: string
}

const MAX_LINES = 500
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

function toExpenseLine(r: ExpenseLineRow): ExpenseLineDto {
  const line = {
    id: r.id,
    sequence: r.sequence,
    spentOn: r.spent_on,
    categoryId: r.category_id,
    description: r.description,
    receiptNo: r.receipt_no,
    taxAmount: r.tax_amount,
    amount: r.amount,
  }
  return line
}

export const findExpenseLines = async (table: ScopedTable<ExpenseLineRow>, expenseId: string): Promise<ExpenseLineDto[]> =>
  (await table.find({ expense_id: expenseId }, { orderBy: [['sequence', 'asc']] })).map(toExpenseLine)

/** Sonradan eklenen toplam, eski belgelerde boştur; satırlardan hesaplanır. */
export async function withExpenseTotals<R extends { id: string; tax_amount_total: string | null; amount_total: string | null }>(
  table: ScopedTable<ExpenseLineRow>,
  rows: R[]
): Promise<R[]> {
  const empty = rows.filter((r) => r.tax_amount_total === null || r.amount_total === null)
  if (!empty.length) return rows
  const lines = await table.find(empty.length === 1 ? { expense_id: empty[0]!.id } : {})
  const byDocument = Map.groupBy(lines, (l) => l.expense_id)
  return rows.map((r) => {
    if (!empty.includes(r)) return r
    const totals = expenseTotals((byDocument.get(r.id) ?? []).map(toExpenseLine))
    return { ...r, tax_amount_total: r.tax_amount_total ?? totals.taxAmountTotal, amount_total: r.amount_total ?? totals.amountTotal }
  })
}

/** Satırları doğrular; hata yolu "lines.<sıra>.<alan>" biçimindedir. */
export function readExpenseLines(input: unknown, r: InputReader): ExpenseLineInput[] {
  const raw = (input as { lines?: unknown } | null | undefined)?.lines
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('satır listesi olmalı') })
    return []
  }
  if (raw.length > MAX_LINES) {
    r.issues.push({ path: 'lines', message: __('en çok {MAX_LINES} satır olabilir', { MAX_LINES }) })
    return []
  }
  return raw.map((item: unknown, i) => {
    const line = new InputReader(item)
    const value = readExpenseLine(line)
    r.absorb(`lines.${i}`, line)
    return value
  })
}

function readExpenseLine(r: InputReader): ExpenseLineInput {
  const id = r.text('id', { pattern: ID }) || undefined
  const spentOn = r.text('spentOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const categoryId = r.text('categoryId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const description = r.text('description', { max: 200 }) ?? ''
  const receiptNo = r.text('receiptNo', { max: 200 }) ?? ''
  const taxAmount = r.text('taxAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('taxAmount', taxAmount, { min: '0' })
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  return {
    ...(id ? { id } : {}),
    spentOn: spentOn as string,
    categoryId: categoryId as string,
    description,
    receiptNo,
    ...(taxAmount !== undefined ? { taxAmount } : {}),
    amount: amount as string,
  }
}

const columnsOf = (input: ExpenseLineInput) => ({
  spent_on: input.spentOn,
  category_id: input.categoryId,
  description: input.description ?? '',
  receipt_no: input.receiptNo ?? '',
  tax_amount: input.taxAmount ?? null,
  amount: input.amount,
})

/** Belgenin satırlarını verilen listeye eşitler: kayıtlı satır kimliğini korur, listede olmayan silinir. */
export async function saveExpenseLines(
  table: ScopedTable<ExpenseLineRow>,
  ctx: Pick<HandlerContext, 'newId' | 'companyId'>,
  expenseId: string,
  input: readonly ExpenseLineInput[]
): Promise<void> {
  const old = new Set((await table.find({ expense_id: expenseId })).map((r) => r.id))
  for (const [i, line] of input.entries()) {
    const values = { sequence: i + 1, ...columnsOf(line) }
    if (line.id && old.delete(line.id)) await table.update({ id: line.id }, values)
    else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, expense_id: expenseId, ...values })
  }
  for (const id of old) await table.delete({ id })
}

/** Satırdaki bağlı kaydı kimliğiyle bulur (infrastructure/adapters/expense-line-refs.ts). */
export interface ExpenseLineRefs {
  categoryId(id: string): Promise<unknown>
}

/** Satırlardaki bağlantılar var olan kayıtları göstermeli; kayıtlı satırda yalnızca değişen bağlantı denetlenir. */
export async function assertExpenseLineRefs(
  refs: ExpenseLineRefs,
  input: readonly ExpenseLineInput[],
  before: readonly ExpenseLineRow[] = []
): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  const known = new Map<string, boolean>()
  for (const [i, line] of input.entries()) {
    const old = line.id ? before.find((r) => r.id === line.id) : undefined
    const links = [
      { field: 'categoryId', value: line.categoryId, old: old?.category_id, find: refs.categoryId },
    ]
    for (const { field, value, old: saved, find } of links) {
      if (!value || value === saved) continue
      const key = `${field}:${value}`
      if (!known.has(key)) {
        const found = await find(value).catch((error: unknown) => {
          if (error instanceof NotFoundError) return undefined
          throw error
        })
        known.set(key, !!found)
      }
      if (!known.get(key)) issues.push({ path: `lines.${i}.${field}`, message: __('kayıt bulunamadı') })
    }
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}
