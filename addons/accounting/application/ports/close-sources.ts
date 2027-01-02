/** Ay kapanışının ve mutabakatın diğer modüllerden okudukları (ADR-0082). Modül kurulu değilse ya da izin yoksa null döner. */
import type { ControlBalances, MonthEndStatus } from '../../domain/month-end.ts'

/** `none`: o ay için hiç açılmamış, `open`: açılmış ama kesinleşmemiş */
export type MonthlyRunState = 'none' | 'open' | 'posted'
export interface CloseSources {
  finance(from: string, to: string): Promise<MonthEndStatus | null>
  balances(date: string): Promise<ControlBalances | null>
  /** `month`: YYYY-AA. Modül hiç kullanılmamışsa da null. */
  payroll(month: string): Promise<MonthlyRunState | null>
  depreciation(month: string): Promise<MonthlyRunState | null>
  /** Gün → iş gününün yüzdesi; insan kaynakları kurulu değilse boş */
  workdays(from: string, to: string): Promise<ReadonlyMap<string, number>>
}
