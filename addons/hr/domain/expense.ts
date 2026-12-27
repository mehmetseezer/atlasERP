/** Masraf talebi: satır ve belge kuralları. Saf TypeScript, I/O yok. Tutarlar KDV dahil ve TL'dir. */
import { Money, __ } from '@atlas/kernel'

const CURRENCY = 'TRY'
const DECIMALS = /^\d{1,13}(\.\d{1,2})?0*$/

/** Kuralların gördüğü satır alanları */
export interface ExpenseLineValues {
  readonly spentOn: string
  readonly categoryId: string
  readonly description?: string | null | undefined
  readonly receiptNo?: string | null | undefined
  readonly taxAmount?: string | null | undefined
  readonly amount: string
}

const tl = (value: string | null | undefined): Money => Money.parse(value || '0', CURRENCY)
const sum = (values: ReadonlyArray<string | null | undefined>) => values.reduce((total, v) => total.add(tl(v)), Money.zero(CURRENCY)).toDecimalString()

/** Belgede saklanan toplamlar */
export function expenseTotals(lines: readonly ExpenseLineValues[]) {
  return { taxAmountTotal: sum(lines.map((l) => l.taxAmount)), amountTotal: sum(lines.map((l) => l.amount)) }
}

/** Kaydederken denetlenen satır hataları; yol "lines.<sıra>.<alan>" biçimindedir. */
export function expenseLineIssues(lines: readonly ExpenseLineValues[], today: string): Array<{ path: string; message: string }> {
  return lines.flatMap((l, i) => {
    const at = (field: string, message: string) => ({ path: `lines.${i}.${field}`, message })
    if (!DECIMALS.test(l.amount)) return [at('amount', __('en çok 2 ondalıklı tutar'))]
    if (l.taxAmount && !DECIMALS.test(l.taxAmount)) return [at('taxAmount', __('en çok 2 ondalıklı tutar'))]
    return [
      ...(tl(l.amount).isZero() ? [at('amount', __('sıfırdan büyük olmalı'))] : []),
      ...(tl(l.amount).subtract(tl(l.taxAmount)).isNegative() ? [at('taxAmount', __('tutardan büyük olamaz'))] : []),
      ...(l.spentOn > today ? [at('spentOn', 'gelecekte olamaz')] : []),
    ]
  })
}

/** Onaya giderken çalışır; boş liste belgenin uygun olduğunu söyler. */
export function expenseProblems(lines: readonly ExpenseLineValues[]): string[] {
  return lines.length ? [] : [__('En az bir satır girin.')]
}

/** Aynı gün ve türde üst sınırı aşan toplamlar */
export function overLimit(lines: readonly ExpenseLineValues[], limitOf: (categoryId: string) => string | null): Array<{ categoryId: string; spentOn: string; total: string; limit: string }> {
  return [...Map.groupBy(lines, (l) => `${l.categoryId}|${l.spentOn}`).values()].flatMap((list) => {
    const { categoryId, spentOn } = list[0]!
    const limit = limitOf(categoryId)
    const total = sum(list.map((l) => l.amount))
    return limit && tl(limit).subtract(tl(total)).isNegative() ? [{ categoryId, spentOn, total, limit: tl(limit).toDecimalString() }] : []
  })
}
