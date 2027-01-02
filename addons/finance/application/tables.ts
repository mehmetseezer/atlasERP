import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type {
  AllocationRow,
  BalanceLetterRow,
  BankAccountRow,
  BankLineRow,
  BankRuleRow,
  BankStatementRow,
  CashClosingRow,
  CashEntryRow,
  CashboxRow,
  CollectionNoteRow,
  FxDifferenceRow,
  FxRevaluationLineRow,
  FxRevaluationRow,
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
  PaymentRunLineRow,
  PaymentRunRow,
  PlannedPaymentRow,
  ReconciliationRow,
  SettingsRow,
} from './rows.ts'
// atlas:row-imports

export interface FinanceTables {
  invoices: ScopedTable<InvoiceRow>
  invoiceLines: ScopedTable<InvoiceLineRow>
  invoiceTaxes: ScopedTable<InvoiceTaxRow>
  installments: ScopedTable<InstallmentRow>
  ledger: ScopedTable<LedgerRow>
  cashboxes: ScopedTable<CashboxRow>
  bankAccounts: ScopedTable<BankAccountRow>
  cashEntries: ScopedTable<CashEntryRow>
  payments: ScopedTable<PaymentRow>
  allocations: ScopedTable<AllocationRow>
  reconciliations: ScopedTable<ReconciliationRow>
  moneyMoves: ScopedTable<MoneyMoveRow>
  settings: ScopedTable<SettingsRow>
  cashClosings: ScopedTable<CashClosingRow>
  instruments: ScopedTable<InstrumentRow>
  instrumentSlips: ScopedTable<InstrumentSlipRow>
  instrumentSlipLines: ScopedTable<InstrumentSlipLineRow>
  instrumentMoves: ScopedTable<InstrumentMoveRow>
  paymentRequests: ScopedTable<PaymentRequestRow>
  bankStatements: ScopedTable<BankStatementRow>
  bankLines: ScopedTable<BankLineRow>
  bankRules: ScopedTable<BankRuleRow>
  fxDifferences: ScopedTable<FxDifferenceRow>
  fxRevaluations: ScopedTable<FxRevaluationRow>
  fxRevaluationLines: ScopedTable<FxRevaluationLineRow>
  paymentRuns: ScopedTable<PaymentRunRow>
  paymentRunLines: ScopedTable<PaymentRunLineRow>
  balanceLetters: ScopedTable<BalanceLetterRow>
  collectionNotes: ScopedTable<CollectionNoteRow>
  plannedPayments: ScopedTable<PlannedPaymentRow>
  // atlas:table-types
}
