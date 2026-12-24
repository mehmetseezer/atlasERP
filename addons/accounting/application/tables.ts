/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type { ScopedTable } from '@atlas/sdk'
import type { AccountRow, EntryRow, FiscalYearRow, LineRow, PeriodRow } from './rows.ts'
// atlas:row-imports

export interface AccountingTables {
  accounts: ScopedTable<AccountRow>
  years: ScopedTable<FiscalYearRow>
  periods: ScopedTable<PeriodRow>
  entries: ScopedTable<EntryRow>
  lines: ScopedTable<LineRow>
  // atlas:table-types
}
