import type { Money } from '@atlas/kernel'
import { tl, type Legal } from '../domain/legal.ts'
import { MONTH_DAYS } from '../domain/slip.ts'
import type { ContractRow } from './contract.ts'

/** Ücretin aylık karşılığı: günlük ücret 30 günle, saatlik ücret aylık çalışma saatiyle çarpılır. */
export function monthlyWage(contract: Pick<ContractRow, 'is_minimum_wage' | 'wage_period' | 'amount'>, legal: Legal, monthlyHours: number): Money {
  if (contract.is_minimum_wage) return legal.money('asgari_ucret_brut')
  const amount = tl(contract.amount)
  return amount.multiply(contract.wage_period === 'daily' ? MONTH_DAYS : contract.wage_period === 'hourly' ? monthlyHours : 1)
}
