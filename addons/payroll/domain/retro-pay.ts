/**
 * Fark bordrosu (ADR-0052): geriye dönük artışın bir aya düşen farkı ve primi. Prim, farkın ait olduğu ayın oranı ve
 * tavanıyla bulunur (5510 md. 80 ve 82); gelir ve damga vergisi ödendiği ayda kesilir. Saf TypeScript: I/O yok.
 */
import { ratio, type Money } from '@atlas/kernel'
import { max, min, ZERO, type Legal } from './legal.ts'
import { contributions, sgkLimits, type SgkStatus } from './slip.ts'

/** Aylık ücretle birlikte değişen bordro kalemleri: ücret, fazla mesai, fazla süreli çalışma, tatil çalışması */
export const WAGE_LINES: readonly string[] = ['UCRET', 'FAZLAMESAI', 'FAZLASURE', 'TATIL']

export interface RetroMonthInput {
  readonly oldWage: Money
  readonly newWage: Money
  /** Ayın bordrosundaki ücrete bağlı kalemlerin toplamı */
  readonly paid: Money
  /** Önceki fark bordrolarında bu ay için verilen */
  readonly settled: Money
  readonly days: number
  readonly status: SgkStatus
  /** Ayda bildirilmiş prim matrahı; çıkış hesabı ve önceki farklar dahil */
  readonly sgkUsed: Money
}
export interface RetroMonth {
  readonly gross: Money
  readonly sgkBase: Money
  readonly sgkEmployee: Money
  readonly unemploymentEmployee: Money
  readonly sgkEmployer: Money
  readonly unemploymentEmployer: Money
}

export function retroMonth(legal: Legal, x: RetroMonthInput): RetroMonth {
  const due = x.oldWage.isZero() ? x.paid : x.paid.multiply(ratio(x.newWage.amount, x.oldWage.amount))
  const gross = max(due.subtract(x.paid).subtract(x.settled), ZERO)
  // Çırak ve stajyerin primi asgari ücretten yatar, farkla değişmez.
  const sgkBase = x.status === 'trainee' ? ZERO : min(gross, max(sgkLimits(legal, x.days).ceiling.subtract(x.sgkUsed), ZERO))
  const c = contributions(legal, x.status)
  return {
    gross,
    sgkBase,
    sgkEmployee: sgkBase.multiply(c.employee),
    unemploymentEmployee: sgkBase.multiply(c.unemploymentEmployee),
    sgkEmployer: sgkBase.multiply(c.employer),
    unemploymentEmployer: sgkBase.multiply(c.unemploymentEmployer),
  }
}
