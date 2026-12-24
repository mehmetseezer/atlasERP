import type { RegisterContext } from '@atlas/sdk'
import type { FinanceTables } from '../application/tables.ts'
import type { InstallmentRow, InvoiceLineRow, InvoiceRow, InvoiceTaxRow, LedgerRow } from '../application/rows.ts'
// atlas:row-imports

export function financeTables(data: RegisterContext['data']): FinanceTables {
  return {
    invoices: data.table<InvoiceRow>('finance_invoices'),
    invoiceLines: data.table<InvoiceLineRow>('finance_invoice_lines'),
    invoiceTaxes: data.table<InvoiceTaxRow>('finance_invoice_taxes'),
    installments: data.table<InstallmentRow>('finance_installments'),
    ledger: data.table<LedgerRow>('finance_partner_ledger'),
    // atlas:tables
  }
}
