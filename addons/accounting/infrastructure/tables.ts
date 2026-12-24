import type { RegisterContext } from '@atlas/sdk'
import type { AccountingTables } from '../application/tables.ts'
import type { AccountRow, EntryRow, FiscalYearRow, LineRow, MappingRuleRow, PeriodRow, PostingLogRow } from '../application/rows.ts'
// atlas:row-imports

export function accountingTables(data: RegisterContext['data']): AccountingTables {
  return {
    accounts: data.table<AccountRow>('accounting_accounts'),
    years: data.table<FiscalYearRow>('accounting_fiscal_years'),
    periods: data.table<PeriodRow>('accounting_periods'),
    entries: data.table<EntryRow>('accounting_journal_entries'),
    lines: data.table<LineRow>('accounting_journal_lines'),
    rules: data.table<MappingRuleRow>('accounting_mapping_rules'),
    postingLog: data.table<PostingLogRow>('accounting_posting_log'),
    // atlas:tables
  }
}
