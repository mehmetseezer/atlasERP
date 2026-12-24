import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). */
import type { InstallmentRow, InvoiceLineRow, InvoiceRow, InvoiceTaxRow, LedgerRow } from './rows.ts'
// atlas:row-imports

export interface FinanceTables {
  invoices: ScopedTable<InvoiceRow>
  invoiceLines: ScopedTable<InvoiceLineRow>
  invoiceTaxes: ScopedTable<InvoiceTaxRow>
  installments: ScopedTable<InstallmentRow>
  ledger: ScopedTable<LedgerRow>
  // atlas:table-types
}
