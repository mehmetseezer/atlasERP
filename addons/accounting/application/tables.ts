/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type { ScopedTable } from '@atlas/sdk'
import type {
  AccountRow,
  CostCenterRow,
  EntryRow,
  FiscalYearRow,
  LineRow,
  MappingRuleRow,
  PeriodRow,
  PostingLogRow,
  RecurringEntryRow,
  SettingsRow,
  TaxFilingRow,
  VatReturnRecord,
} from './rows.ts'
// atlas:row-imports

export interface AccountingTables {
  accounts: ScopedTable<AccountRow>
  years: ScopedTable<FiscalYearRow>
  periods: ScopedTable<PeriodRow>
  entries: ScopedTable<EntryRow>
  lines: ScopedTable<LineRow>
  rules: ScopedTable<MappingRuleRow>
  postingLog: ScopedTable<PostingLogRow>
  costCenters: ScopedTable<CostCenterRow>
  settings: ScopedTable<SettingsRow>
  vatReturns: ScopedTable<VatReturnRecord>
  recurring: ScopedTable<RecurringEntryRow>
  taxFilings: ScopedTable<TaxFilingRow>
  // atlas:table-types
}
