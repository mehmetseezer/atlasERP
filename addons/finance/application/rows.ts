/** Finans tablolarının satır biçimleri (infrastructure/migrations ile aynı). */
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
  account_role: 'goods' | 'service' | 'expense' | 'asset'
  source_module: string
  source_type: string
  source_id: string
  source_line_id: string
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
  doc_type: 'invoice' | 'invoice_cancel' | 'payment' | 'payment_cancel' | 'opening'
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
  created_at: string
}
