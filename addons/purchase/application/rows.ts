/** Satın alma tablolarının satır biçimleri (infrastructure/migrations ile aynı). */
import type { BillPolicy, OrderStatus, PriceSource, ReceiptStatus } from '../domain/purchase.ts'

export type SupplierPriceRow = {
  id: string
  company_id: string
  supplier_id: string
  variant_id: string
  supplier_product_code: string
  supplier_product_name: string
  min_qty: string
  unit_price: string
  currency_code: string
  lead_days: number | null
  valid_from: string
  valid_to: string
  is_preferred: number
  version: number
  created_at: string
  updated_at: string
}

export type OrderRow = {
  id: string
  company_id: string
  number: string
  status: OrderStatus
  supplier_id: string
  contact_person_id: string | null
  order_date: string
  expected_date: string
  currency_code: string
  rate: string
  payment_term_id: string | null
  incoterm: string | null
  warehouse_id: string | null
  buyer_user_id: string | null
  agreement_id: string | null
  rfq_id: string | null
  supplier_ref: string
  bill_policy: BillPolicy
  subtotal: string
  discount_total: string
  tax_total: string
  withholding_total: string
  total: string
  total_local: string
  receipt_status: ReceiptStatus
  bill_status: ReceiptStatus
  approval_request_id: string | null
  approval_reason: string
  cancel_reason: string
  confirmed_at: string
  /** Tedarikçiye iletildiği an; iletilmediyse boş */
  sent_at: string
  /** E-postayla gittiyse alıcı adresi */
  sent_to: string
  acknowledged_at: string
  /** Tedarikçinin söz verdiği teslim günü */
  promised_date: string
  notes_supplier: string
  notes_internal: string
  version: number
  created_at: string
  updated_at: string
}

export type OrderLineRow = {
  id: string
  company_id: string
  order_id: string
  sequence: number
  variant_id: string
  supplier_product_code: string
  description: string
  qty_ordered: string
  qty_received: string
  qty_billed: string
  qty_returned: string
  /** İade edilip iade faturası kesilmemiş miktar (faturası beklenmez) */
  qty_waived: string
  uom_code: string
  unit_price: string
  price_source: PriceSource
  discount: string
  tax_ids: string
  tax_rate: string
  withholding_code: string
  withholding_rate: string
  line_gross: string
  line_discount: string
  line_subtotal: string
  line_tax: string
  line_withholding: string
  line_total: string
  expected_date: string
  requisition_line_id: string | null
  cost_center_id: string | null
}

export type SettingsRow = {
  id: string
  company_id: string
  receipt_on_confirm: number
  receipt_tolerance: string
  price_tolerance_percent: string
  price_tolerance_amount: string
  default_bill_policy: BillPolicy
  reorder_target: 'requisition' | 'order'
  rfq_min_suppliers: number
  rfq_threshold: string
  require_award_reason: number
  ack_days: number
  version: number
  updated_at: string
}

export type MoveRow = {
  id: string
  company_id: string
  order_id: string
  order_line_id: string
  kind: 'receipt' | 'bill'
  source_type: string
  source_id: string
  source_no: string
  qty: string
  unit_price: string
  /** Faturanın kuru; kabulde boş */
  rate: string
  /** Faturanın stok maliyetine yansıttığı birim maliyet (yerel para); yansıtmadıysa boş */
  stock_cost: string
  is_cancelled: number
  created_at: string
  updated_at: string
}

export type ReturnRow = {
  id: string
  company_id: string
  number: string
  order_id: string
  supplier_id: string
  buyer_user_id: string | null
  return_date: string
  reason: string
  status: 'draft' | 'confirmed' | 'cancelled'
  transfer_no: string
  /** 1: mal karantinadan çıkar */
  from_quarantine: number
  confirmed_at: string
  version: number
  created_at: string
  updated_at: string
}

export type ReturnLineRow = {
  id: string
  company_id: string
  return_id: string
  order_line_id: string
  variant_id: string
  qty: string
  uom_code: string
  sequence: number
}

export type RequisitionRow = {
  id: string
  company_id: string
  number: string
  status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'in_progress' | 'done' | 'cancelled'
  source: 'manual' | 'reorder' | 'api'
  origin_ref: string
  requested_by: string | null
  department: string
  cost_center_id: string | null
  warehouse_id: string | null
  needed_by: string
  reason: string
  estimated_total: string
  approval_request_id: string | null
  decision_note: string
  submitted_at: string
  approved_at: string
  version: number
  created_at: string
  updated_at: string
}

export type RequisitionLineRow = {
  id: string
  company_id: string
  requisition_id: string
  sequence: number
  variant_id: string | null
  description: string
  qty: string
  uom_code: string
  estimated_price: string
  suggested_supplier_id: string | null
  needed_by: string
  rfq_line_id: string | null
  order_id: string | null
  order_line_id: string | null
}

export type MatchExceptionRow = {
  id: string
  company_id: string
  order_id: string
  order_line_id: string
  bill_id: string
  bill_no: string
  bill_line_ref: string
  type: 'price' | 'qty'
  expected: string
  actual: string
  qty: string
  currency_code: string
  status: 'open' | 'accepted' | 'rejected' | 'void'
  note: string
  resolved_by: string | null
  resolved_at: string
  version: number
  created_at: string
  updated_at: string
}

export type RfqRow = {
  id: string
  company_id: string
  number: string
  status: 'draft' | 'sent' | 'bids_received' | 'awarded' | 'cancelled'
  /** JSON dizi */
  supplier_ids: string
  deadline: string
  currency_code: string
  terms_text: string
  estimated_total: string
  buyer_user_id: string | null
  winner_bid_id: string | null
  award_reason: string
  order_id: string | null
  sent_at: string
  awarded_at: string
  /** JSON dizi: e-posta giden tedarikçiler */
  mailed_supplier_ids: string
  version: number
  created_at: string
  updated_at: string
}

export type RfqLineRow = {
  id: string
  company_id: string
  rfq_id: string
  sequence: number
  variant_id: string
  description: string
  qty: string
  uom_code: string
  estimated_price: string
  /** JSON dizi */
  requisition_line_ids: string
}

export type BidRow = {
  id: string
  company_id: string
  rfq_id: string
  supplier_id: string
  received_at: string
  valid_until: string
  currency_code: string
  payment_term_id: string | null
  lead_days: number | null
  notes: string
  is_winner: number
  version: number
  created_at: string
  updated_at: string
}

export type BidLineRow = {
  id: string
  company_id: string
  bid_id: string
  rfq_line_id: string
  unit_price: string
  discount: string
  qty_offered: string
  lead_days: number | null
  is_awarded: number
}

export type AgreementRow = {
  id: string
  company_id: string
  number: string
  supplier_id: string
  type: 'price' | 'quantity'
  valid_from: string
  valid_to: string
  currency_code: string
  status: 'draft' | 'active' | 'cancelled'
  notes: string
  buyer_user_id: string | null
  version: number
  created_at: string
  updated_at: string
}

export type AgreementLineRow = {
  id: string
  company_id: string
  agreement_id: string
  sequence: number
  variant_id: string
  unit_price: string
  qty_committed: string
  qty_ordered: string
}

export type ReorderSuggestionRow = {
  id: string
  company_id: string
  variant_id: string
  warehouse_id: string
  qty: string
  route: string
  origin_ref: string
  status: 'open' | 'done' | 'dismissed'
  target_type: 'requisition' | 'order'
  target_id: string
  target_line_id: string
  times_suggested: number
  /** 1: miktarın içinde kabul edilmiş planlama (MRP) önerisi var */
  planned: number
  version: number
  created_at: string
  updated_at: string
}

/** Fason hizmet siparişinin üretimdeki kaynağı (0010_subcontracts.sql) */
export type SubcontractRow = {
  id: string
  company_id: string
  source_id: string
  source_no: string
  supplier_id: string
  variant_id: string
  order_id: string
  qty: string
  qty_received: string
  created_at: string
  updated_at: string
}

export type SupplierScoreRow = {
  id: string
  company_id: string
  supplier_id: string
  /** YYYY-AA */
  period: string
  receipts_measured: number
  receipts_on_time: number
  on_time_rate: string
  qty_received: string
  qty_returned: string
  return_rate: string
  /** quality.supplier-score-updated.v1 ile gelir */
  qty_inspected: string
  qty_rejected: string
  quality_reject_rate: string
  bills_measured: number
  price_variance: string
  version: number
  created_at: string
  updated_at: string
}

/** Kesinleşmiş alış iade faturası × sipariş satırı. */
export type CreditRow = {
  id: string
  company_id: string
  order_id: string
  order_line_id: string
  source_id: string
  source_no: string
  qty: string
  is_cancelled: number
  created_at: string
  updated_at: string
}

/** İthalat dosyası (0012_import_files.sql) */
export type ImportFileRow = {
  id: string
  company_id: string
  number: string
  title: string
  status: 'open' | 'allocated'
  transport_no: string
  declaration_no: string
  declaration_date: string | null
  arrival_date: string | null
  notes: string
  allocated_at: string | null
  inventory_value: string
  variance_value: string
  version: number
  created_at: string
  updated_at: string
}

export type ImportLineRow = {
  id: string
  company_id: string
  file_id: string
  sequence: number
  order_id: string
  order_line_id: string
  variant_id: string
  qty: string
  weight: string | null
  skip_qty: string
  allocated: string
}

export type ImportCostRow = {
  id: string
  company_id: string
  file_id: string
  sequence: number
  kind: string
  basis: string
  description: string
  supplier_id: string | null
  document_no: string
  currency_code: string
  amount: string
  rate: string
  amount_local: string
}
