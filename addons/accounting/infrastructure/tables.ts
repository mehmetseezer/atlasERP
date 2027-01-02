import type { RegisterContext } from '@atlas/sdk'
import type { AccountingTables } from '../application/tables.ts'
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
} from '../application/rows.ts'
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
    costCenters: data.table<CostCenterRow>('accounting_cost_centers'),
    settings: data.table<SettingsRow>('accounting_settings'),
    vatReturns: data.table<VatReturnRecord>('accounting_vat_returns'),
    recurring: data.table<RecurringEntryRow>('accounting_recurring_entries'),
    taxFilings: data.table<TaxFilingRow>('accounting_tax_filings'),
    // atlas:tables
  }
}
