/**
 * Integration event sözleşmesi: payroll.payroll-posted.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

const AMOUNTS = ['gross', 'sgkEmployee', 'unemploymentEmployee', 'incomeTax', 'stampTax', 'deductions', 'payable', 'sgkEmployer', 'unemploymentEmployer', 'incentive', 'employerCost'] as const
/**
 * Masraf merkezinin toplamları (TL). `incomeTax` ve `stampTax` istisna düşülmüş, ödenecek vergidir; brüt = işçi
 * payları + vergiler + `deductions` + `payable`. Kişi bilgisi taşımaz.
 */
export type PayrollCostCenterV1 = { readonly costCenter: string; readonly employees: number } & { readonly [K in (typeof AMOUNTS)[number]]: string }

export interface PayrollPostedV1Payload {
  readonly periodId: string
  readonly number: string
  readonly month: string
  /** Muhasebe tarihi: ayın son günü */
  readonly date: string
  readonly costCenters: readonly PayrollCostCenterV1[]
}

export const PayrollPostedV1 = defineEvent<PayrollPostedV1Payload>('payroll.payroll-posted.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parsePayrollPostedV1(payload: unknown): PayrollPostedV1Payload {
  const v = (payload ?? {}) as Partial<PayrollPostedV1Payload>
  if (typeof v.periodId !== 'string' || v.periodId.length === 0) throw new Error('periodId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.month !== 'string' || v.month.length === 0) throw new Error('month boş olmayan metin olmalı')
  if (typeof v.date !== 'string' || v.date.length === 0) throw new Error('date boş olmayan metin olmalı')
  if (!Array.isArray(v.costCenters)) throw new Error('costCenters liste olmalı')
  return {
    periodId: v.periodId!,
    number: v.number!,
    month: v.month!,
    date: v.date,
    costCenters: v.costCenters.map(parseCostCenter),
  }
}

function parseCostCenter(raw: unknown): PayrollCostCenterV1 {
  const c = (raw ?? {}) as Partial<PayrollCostCenterV1>
  if (typeof c.costCenter !== 'string') throw new Error('costCenters.costCenter metin olmalı')
  if (typeof c.employees !== 'number') throw new Error('costCenters.employees sayı olmalı')
  for (const key of AMOUNTS) if (typeof c[key] !== 'string') throw new Error(`costCenters.${key} metin olmalı`)
  return c as PayrollCostCenterV1
}
