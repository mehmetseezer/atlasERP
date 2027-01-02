/** Muhasebe tablolarının satır biçimleri (infrastructure/migrations ile aynı). */
import type { AccountType, Balance, CostSet } from '../domain/chart.ts'
import type { DocumentType, EntryStatus, EntryType } from '../domain/entry.ts'

export type AccountRow = {
  id: string
  company_id: string
  code: string
  name: string
  parent_id: string | null
  level: number
  type: AccountType
  normal_balance: Balance
  is_postable: number
  is_system: number
  requires_partner: number
  requires_cost_center: number
  currency_code: string | null
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type FiscalYearRow = {
  id: string
  company_id: string
  year: number
  start_date: string
  end_date: string
  status: 'open' | 'closing' | 'closed'
  cost_set: CostSet
  version: number
  created_at: string
  updated_at: string
}

export type PeriodRow = {
  id: string
  company_id: string
  fiscal_year_id: string
  month: number
  start_date: string
  end_date: string
  status: 'open' | 'soft_locked' | 'locked'
  locked_modules: string
  version: number
  created_at: string
  updated_at: string
}

export type EntryRow = {
  id: string
  company_id: string
  number: string | null
  journal_no: number | null
  date: string
  period_id: string
  type: EntryType
  description: string
  status: EntryStatus
  source_module: string
  source_event: string
  source_type: string
  source_id: string
  source_no: string
  total_debit: string
  total_credit: string
  reversal_of_id: string | null
  reversal_reason: string
  posted_at: string
  posted_by: string | null
  approval_request_id: string | null
  version: number
  created_at: string
  updated_at: string
}

export type LineRow = {
  id: string
  company_id: string
  entry_id: string
  sequence: number
  account_id: string
  period_id: string
  is_posted: number
  debit: string
  credit: string
  currency_code: string
  amount_currency: string
  rate: string
  partner_id: string | null
  partner_code: string
  partner_name: string
  description: string
  document_type: DocumentType | ''
  document_no: string
  document_date: string
  cashbox_id: string | null
  bank_account_id: string | null
  cost_center_id: string | null
}

export type MappingRuleRow = {
  id: string
  company_id: string
  event_type: string
  account_role: string
  partner_group_id: string | null
  product_category_id: string | null
  tax_id: string | null
  currency_code: string | null
  cost_center_id: string | null
  account_id: string
  priority: number
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type PostingLogRow = {
  id: string
  company_id: string
  event_id: string
  event_type: string
  occurred_at: string
  source_module: string
  source_type: string
  source_id: string
  source_no: string
  document_date: string
  payload: string
  actor_id: string | null
  status: 'posted' | 'failed' | 'skipped'
  error: string
  entry_id: string | null
  attempts: number
  version: number
  created_at: string
  updated_at: string
}

export type CostCenterRow = {
  id: string
  company_id: string
  code: string
  name: string
  parent_id: string | null
  type: 'production' | 'service' | 'admin' | 'sales'
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type SettingsRow = {
  id: string
  company_id: string
  approval_threshold: string
  vat_payable_account_id: string | null
  vat_carried_account_id: string | null
  tax_rate: string
  taxpayer_type: 'corporate' | 'income'
  withholding_frequency: 'monthly' | 'quarterly'
  e_ledger: 'none' | 'monthly' | 'quarterly'
  tax_tracking_start: string
  tax_notice_days: number
  responsible_user_id: string | null
  version: number
  updated_at: string
}

export type VatReturnRecord = {
  id: string
  company_id: string
  period_id: string
  status: 'draft' | 'final'
  carried_in: string
  adjustments: string
  content: string
  finalized_at: string
  finalized_by: string | null
  version: number
  created_at: string
  updated_at: string
}

export type RecurringEntryRow = {
  id: string
  company_id: string
  name: string
  kind: 'expense' | 'income'
  account_from_id: string
  account_to_id: string
  cost_center_id: string | null
  total: string
  start_month: string
  months: number
  is_stopped: number
  version: number
  created_at: string
  updated_at: string
}

export type TaxFilingRow = {
  id: string
  company_id: string
  kind: 'vat1' | 'vat2' | 'withholding' | 'provisional' | 'annual' | 'e_ledger'
  period: string
  due_date: string
  filed_on: string
  filed_by: string | null
  reference: string
  amount: string
  note: string
  additions: string
  deductions: string
  losses: string
  credits: string
  version: number
  created_at: string
  updated_at: string
}
