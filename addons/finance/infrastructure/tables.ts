import type { RegisterContext } from '@atlas/sdk'
import type { FinanceTables } from '../application/tables.ts'
import type {
  AllocationRow,
  BankAccountRow,
  BankLineRow,
  BankRuleRow,
  BankStatementRow,
  CashClosingRow,
  CashEntryRow,
  CashboxRow,
  InstallmentRow,
  InstrumentMoveRow,
  InstrumentRow,
  InstrumentSlipLineRow,
  InstrumentSlipRow,
  InvoiceLineRow,
  InvoiceRow,
  InvoiceTaxRow,
  LedgerRow,
  MoneyMoveRow,
  PaymentRequestRow,
  PaymentRow,
  ReconciliationRow,
  SettingsRow,
} from '../application/rows.ts'
// atlas:row-imports

export function financeTables(data: RegisterContext['data']): FinanceTables {
  return {
    invoices: data.table<InvoiceRow>('finance_invoices', { sealed: { tax_profile_snapshot: {} } }),
    invoiceLines: data.table<InvoiceLineRow>('finance_invoice_lines'),
    invoiceTaxes: data.table<InvoiceTaxRow>('finance_invoice_taxes'),
    installments: data.table<InstallmentRow>('finance_installments'),
    ledger: data.table<LedgerRow>('finance_partner_ledger'),
    cashboxes: data.table<CashboxRow>('finance_cashboxes'),
    bankAccounts: data.table<BankAccountRow>('finance_bank_accounts', { sealed: { iban: { index: 'iban_index' }, account_no: {} } }),
    cashEntries: data.table<CashEntryRow>('finance_cash_entries'),
    payments: data.table<PaymentRow>('finance_payments'),
    allocations: data.table<AllocationRow>('finance_payment_allocations'),
    reconciliations: data.table<ReconciliationRow>('finance_reconciliations'),
    moneyMoves: data.table<MoneyMoveRow>('finance_money_moves'),
    settings: data.table<SettingsRow>('finance_settings'),
    cashClosings: data.table<CashClosingRow>('finance_cash_closings'),
    instruments: data.table<InstrumentRow>('finance_instruments', { sealed: { drawer_tax_no: {}, account_no: {}, qr_data: {} } }),
    instrumentSlips: data.table<InstrumentSlipRow>('finance_instrument_slips'),
    instrumentSlipLines: data.table<InstrumentSlipLineRow>('finance_instrument_slip_lines'),
    instrumentMoves: data.table<InstrumentMoveRow>('finance_instrument_moves'),
    paymentRequests: data.table<PaymentRequestRow>('finance_payment_requests'),
    bankStatements: data.table<BankStatementRow>('finance_bank_statements'),
    bankLines: data.table<BankLineRow>('finance_bank_lines', { sealed: { counterparty_iban: {} } }),
    bankRules: data.table<BankRuleRow>('finance_bank_rules'),
    // atlas:tables
  }
}
