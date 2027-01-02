/** Finans tablolarının satır biçimleri (infrastructure/migrations ile aynı). */
import type { CollectionChannel, CollectionResult } from '../domain/collection.ts'
import type { PlannedFrequency, PlannedKind } from '../domain/planned.ts'
import type { CashPurpose } from '../contracts/treasury.ts'
import type {
  BankAccountType,
  DocumentStatus,
  EntryType,
  PaymentDirection,
  PaymentMethod,
} from '../domain/settlement.ts'
import type { InstrumentDirection, InstrumentKind, InstrumentState, SlipType } from '../domain/instrument.ts'
import type { RuleAction, RuleField, SuggestedBy, Suggestion } from '../domain/bank-match.ts'
import type { Direction, InvoiceStatus, InvoiceType } from '../domain/invoice.ts'

export type InvoiceRow = {
  id: string
  company_id: string
  number: string | null
  direction: Direction
  type: InvoiceType
  status: InvoiceStatus
  partner_id: string
  invoice_date: string
  due_date: string
  due_date_manual: number
  payment_term_id: string | null
  currency_code: string
  rate: string
  subtotal: string
  discount_total: string
  tax_total: string
  withholding_total: string
  total: string
  payable: string
  total_local: string
  payable_local: string
  residual: string
  supplier_invoice_no: string
  return_of_invoice_id: string | null
  dispatch_refs: string
  source_module: string
  source_type: string
  source_id: string
  idempotency_key: string | null
  edocument_policy: 'auto' | 'skip'
  address_snapshot: string
  tax_profile_snapshot: string
  notes: string
  approval_request_id: string | null
  cancel_reason: string
  posted_at: string
  posted_by: string | null
  cancelled_at: string
  /** Alışta: ödemenin durdurulma nedeni; boşsa ödenebilir */
  hold_reason: string
  hold_at: string
  hold_by: string | null
  version: number
  created_at: string
  updated_at: string
}

export type InvoiceLineRow = {
  id: string
  company_id: string
  invoice_id: string
  sequence: number
  variant_id: string | null
  description: string
  qty: string
  uom_code: string
  unit_price: string
  discount_rate: string
  discount_amount: string
  net_amount: string
  tax_amount: string
  withheld_amount: string
  tax_ids: string
  tax_text: string
  withholding_code: string
  exemption_code: string
  cost_center_id: string | null
  analytic_tags: string
  account_role: 'goods' | 'service' | 'expense' | 'asset' | 'landed' | 'service_cost'
  source_module: string
  source_type: string
  source_id: string
  source_line_id: string
  /** İade satırında: asıl faturanın iade edilen satırı */
  return_of_line_id: string | null
}

export type InvoiceTaxRow = {
  id: string
  company_id: string
  invoice_id: string
  tax_id: string
  tax_type: string
  tax_code: string
  base_amount: string
  rate: string
  amount: string
  withholding_code: string
  withheld_amount: string
  exemption_code: string
}

export type InstallmentRow = {
  id: string
  company_id: string
  invoice_id: string
  due_date: string
  amount: string
  residual: string
}

export type LedgerRow = {
  id: string
  company_id: string
  partner_id: string
  date: string
  due_date: string
  doc_type: 'invoice' | 'invoice_cancel' | 'payment' | 'payment_cancel' | 'opening' | 'instrument' | 'instrument_return' | 'instrument_cancel' | 'fx_difference' | 'fx_difference_cancel'
  doc_id: string
  doc_no: string
  description: string
  debit: string
  credit: string
  currency_code: string
  amount_currency: string
  rate: string
  residual: string
  is_opening: number
  /** Çek/senet bordrosunun hareketinde evrak */
  instrument_id: string | null
  created_at: string
}

export type CashboxRow = {
  id: string
  company_id: string
  code: string
  name: string
  currency_code: string
  responsible_user_id: string | null
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type BankAccountRow = {
  id: string
  company_id: string
  code: string
  name: string
  bank_id: string | null
  branch: string
  iban: string
  account_no: string
  currency_code: string
  type: BankAccountType
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type CashClosingRow = {
  id: string
  company_id: string
  cashbox_id: string
  date: string
  expected: string
  counted: string
  difference: string
  note: string
  closed_by: string | null
  closed_at: string
  version: number
}

export type CashEntryRow = {
  id: string
  company_id: string
  number: string | null
  date: string
  type: EntryType
  status: DocumentStatus
  cashbox_id: string | null
  bank_account_id: string | null
  target_cashbox_id: string | null
  target_bank_account_id: string | null
  currency_code: string
  rate: string
  amount: string
  amount_local: string
  purpose: CashPurpose | ''
  description: string
  cancel_reason: string
  posted_at: string
  posted_by: string | null
  cancelled_at: string
  version: number
  created_at: string
  updated_at: string
}

export type PaymentRow = {
  id: string
  company_id: string
  number: string | null
  direction: PaymentDirection
  status: DocumentStatus
  partner_id: string
  date: string
  method: PaymentMethod
  cashbox_id: string | null
  bank_account_id: string | null
  currency_code: string
  rate: string
  amount: string
  amount_local: string
  residual: string
  is_advance: number
  reference: string
  notes: string
  source_module: string
  source_type: string
  source_id: string
  idempotency_key: string | null
  cancel_reason: string
  posted_at: string
  posted_by: string | null
  cancelled_at: string
  version: number
  created_at: string
  updated_at: string
}

export type AllocationRow = {
  id: string
  company_id: string
  payment_id: string
  invoice_id: string
  installment_id: string | null
  amount: string
}

export type ReconciliationRow = {
  id: string
  company_id: string
  partner_id: string
  debit_entry_id: string
  debit_installment_id: string | null
  credit_entry_id: string
  credit_installment_id: string | null
  currency_code: string
  amount: string
  amount_currency: string
  fx_diff: string
  date: string
  auto: number
  created_at: string
}

export type MoneyMoveRow = {
  id: string
  company_id: string
  account_type: 'cashbox' | 'bank'
  account_id: string
  date: string
  doc_type: 'payment' | 'payment_cancel' | 'entry' | 'entry_cancel' | 'instrument' | 'instrument_cancel'
  doc_id: string
  doc_no: string
  description: string
  currency_code: string
  amount_in: string
  amount_out: string
  amount_local: string
  created_at: string
}

export type SettingsRow = {
  id: string
  company_id: string
  auto_reconcile: number
  allow_negative_cash: number
  invoice_due_days: number
  instruments_in_risk: number
  block_on_bounce: number
  instrument_notice_days: number
  instrument_owner_user_id: string | null
  bank_match_days: number
  bank_match_tolerance: string
  collection_follow_days: number
  planned_notice_days: number
  collection_owner_user_id: string | null
  version: number
  updated_at: string
}

export type InstrumentRow = {
  id: string
  company_id: string
  kind: InstrumentKind
  direction: InstrumentDirection
  state: InstrumentState
  state_date: string
  serial_no: string
  drawer_name: string
  drawer_tax_no: string
  bank_id: string | null
  branch: string
  account_no: string
  qr_data: string
  due_date: string
  issue_place: string
  currency_code: string
  amount: string
  rate: string
  amount_local: string
  partner_id: string
  endorsed_to_partner_id: string | null
  bank_account_id: string | null
  notes: string
  duplicate_key: string | null
  created_by: string | null
  version: number
  created_at: string
  updated_at: string
}

export type InstrumentSlipRow = {
  id: string
  company_id: string
  number: string | null
  direction: InstrumentDirection
  kind: InstrumentKind
  type: SlipType
  status: DocumentStatus
  date: string
  partner_id: string | null
  cashbox_id: string | null
  bank_account_id: string | null
  currency_code: string
  notes: string
  cancel_reason: string
  posted_at: string
  posted_by: string | null
  cancelled_at: string
  version: number
  created_at: string
  updated_at: string
}

export type InstrumentSlipLineRow = {
  id: string
  company_id: string
  slip_id: string
  instrument_id: string
}

export type InstrumentMoveRow = {
  id: string
  company_id: string
  instrument_id: string
  slip_id: string
  sequence: number
  date: string
  from_state: InstrumentState
  to_state: InstrumentState
  partner_id: string | null
  cashbox_id: string | null
  bank_account_id: string | null
  note: string
  cancelled_at: string
  created_at: string
}

/** Kalan tutarın sıfır yazılışları (kolon metindir) */
export const ZERO = ['0', '0.0', '0.00', '0.000']

export type PaymentRequestRow = {
  id: string
  company_id: string
  source_type: string
  source_id: string
  source_no: string
  payee_name: string
  currency_code: string
  amount: string
  due_date: string
  description: string
  status: 'open' | 'paid' | 'cancelled'
  cash_entry_id: string | null
  version: number
  created_at: string
  updated_at: string
}

export type BankStatementRow = {
  id: string
  company_id: string
  bank_account_id: string
  format: 'csv' | 'mt940' | 'camt053'
  file_name: string
  period_from: string
  period_to: string
  opening_balance: string
  closing_balance: string
  status: 'imported' | 'reconciling' | 'done'
  created_by: string | null
  version: number
  created_at: string
  updated_at: string
}

export type BankLineRow = {
  id: string
  company_id: string
  statement_id: string
  bank_account_id: string
  sequence: number
  date: string
  value_date: string
  amount: string
  description: string
  counterparty_iban: string
  counterparty_name: string
  reference: string
  fingerprint: string
  match_status: 'unmatched' | 'suggested' | 'matched' | 'ignored'
  suggested_kind: Suggestion['kind'] | ''
  suggested_by: SuggestedBy | ''
  suggested_ref: string
  suggested_partner_id: string
  move_id: string | null
  doc_type: 'payment' | 'entry' | 'instrument' | ''
  doc_id: string
  doc_no: string
  version: number
  updated_at: string
}

export type BankRuleRow = {
  id: string
  company_id: string
  priority: number
  field: RuleField
  pattern: string
  direction: 'any' | 'in' | 'out'
  action: RuleAction
  partner_id: string
  /** Fiş önerisinde paranın karşılığı */
  purpose: CashPurpose | ''
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type FxDifferenceRow = {
  id: string
  company_id: string
  number: string
  date: string
  partner_id: string
  partner_role: 'customer' | 'supplier'
  reconciliation_id: string
  invoice_id: string | null
  description: string
  currency_code: string
  amount_currency: string
  amount: string
  status: 'posted' | 'invoiced' | 'cancelled'
  created_at: string
  updated_at: string
}

export type FxRevaluationRow = {
  id: string
  company_id: string
  number: string
  date: string
  currency_code: string
  rate: string
  gain: string
  loss: string
  status: 'posted' | 'cancelled'
  cancel_reason: string
  created_by: string | null
  version: number
  created_at: string
  updated_at: string
}

export type FxRevaluationLineRow = {
  id: string
  company_id: string
  revaluation_id: string
  kind: 'customer' | 'supplier' | 'cashbox' | 'bank'
  ref_id: string
  amount_currency: string
  carrying: string
  valued: string
  difference: string
}

export type PaymentRunRow = {
  id: string
  company_id: string
  number: string
  date: string
  bank_account_id: string
  currency_code: string
  due_until: string
  status: 'draft' | 'posted'
  created_by: string | null
  version: number
  created_at: string
  updated_at: string
}

export type PaymentRunLineRow = {
  id: string
  company_id: string
  run_id: string
  partner_id: string
  invoice_id: string
  installment_id: string | null
  invoice_no: string
  due_date: string
  amount: string
  selected: number
  payment_id: string | null
}

export type BalanceLetterRow = {
  id: string
  company_id: string
  number: string
  partner_id: string
  date: string
  balance: string
  currencies: string
  status: 'open' | 'agreed' | 'disputed' | 'cancelled'
  answer_date: string
  answer_balance: string
  answer_note: string
  created_by: string | null
  version: number
  created_at: string
  updated_at: string
}

export type CollectionNoteRow = {
  id: string
  company_id: string
  partner_id: string
  date: string
  channel: CollectionChannel
  result: CollectionResult
  promise_date: string
  promise_amount: string
  follow_up_on: string
  contact_name: string
  note: string
  overdue: string
  created_by: string | null
  created_at: string
}

export type PlannedPaymentRow = {
  id: string
  company_id: string
  name: string
  kind: PlannedKind
  purpose: CashPurpose | ''
  partner_id: string | null
  loan_account_id: string | null
  amount: string
  frequency: PlannedFrequency
  next_date: string
  anchor_day: number
  end_date: string
  cashbox_id: string | null
  bank_account_id: string | null
  note: string
  is_active: number
  created_by: string | null
  version: number
  created_at: string
  updated_at: string
}
