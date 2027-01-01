import type { ScopedTable } from '@atlas/sdk'
import type { LineType, OrderStatus, QuotationStatus } from '../domain/sales.ts'
import type { TeamRow } from './team.ts'
import type { TeamLineRow } from './team-line.ts'
import type { TargetRow } from './target.ts'
import type { TargetLineRow } from './target-line.ts'
import type { DiscountAgreementRow } from './discount-agreement.ts'

type InvoicePolicy = 'ordered' | 'delivered'

/** Teklif ve sipariş başlığının ortak kolonları. */
export type HeaderRow = {
  id: string
  company_id: string
  number: string
  customer_id: string
  contact_person_id: string | null
  invoice_address_id: string | null
  delivery_address_id: string | null
  document_date: string
  currency_code: string
  rate: string
  pricelist_id: string | null
  payment_term_id: string | null
  incoterm: string | null
  sales_rep_user_id: string | null
  /** Temsilcinin belge kaydedilirkenki satış ekibi */
  team_id: string | null
  subtotal: string
  discount_total: string
  tax_total: string
  withholding_total: string
  total: string
  total_local: string
  notes_customer: string
  notes_internal: string
  version: number
  created_at: string
  updated_at: string
}

export type QuotationRow = HeaderRow & {
  revision: number
  /** Bir önceki revizyon */
  revised_from_id: string | null
  status: QuotationStatus
  valid_until: string
  lost_reason_id: string | null
  lost_note: string
  order_id: string | null
  proforma_no: string
  /** Teklifi açan kayıt (CRM fırsatı); boşsa satıştan açılmıştır */
  source: string
  sent_at: string
  /** Müşterinin yeniden aranacağı gün; boşsa takip planlanmamıştır */
  follow_up_date: string
  follow_up_note: string
}

export type OrderRow = HeaderRow & {
  status: OrderStatus
  quotation_id: string | null
  customer_po_no: string
  customer_po_date: string
  requested_date: string
  /** Müşteriye söz verilen teslim tarihi; boşsa istenen tarih geçerlidir */
  committed_date: string
  /** Sevk deposu; boşsa stock modülünün ana deposu */
  warehouse_id: string | null
  invoice_policy: InvoicePolicy
  delivery_status: 'none' | 'partial' | 'full'
  invoice_status: 'none' | 'to_invoice' | 'partial' | 'full'
  credit_check_result: string
  hold_reason: string
  confirmed_at: string
  approval_request_id: string | null
  approval_reason: string
  credit_total: string
  proforma_no: string
  /** Temsilcinin onaya gönderdiği an; gönderilmediyse boş */
  submitted_at: string
  submitted_by: string | null
}

export type LineRow = {
  id: string
  company_id: string
  document_id: string
  sequence: number
  type: LineType
  variant_id: string | null
  description: string
  qty: string
  uom_code: string | null
  list_price: string | null
  unit_price: string
  price_includes_tax: number
  discount1: string
  discount2: string
  discount3: string
  tax_ids: string
  tax_rate: string
  exemption_code: string
  withholding_code: string
  withholding_rate: string
  line_gross: string
  line_discount: string
  line_subtotal: string
  line_tax: string
  line_withholding: string
  line_total: string
  is_optional: number
  /** İskontonun geldiği anlaşma kodları (virgülle); elle girilen iskontoda boş */
  agreement_codes: string
}

export type OrderLineRow = LineRow & {
  qty_delivered: string
  qty_invoiced: string
  qty_returned: string
  /** İade edilip iade faturası kesilmemiş miktar (faturalanmaz) */
  qty_waived: string
  requested_date: string
  /** Onay anındaki toplam maliyet (yerel para birimi); bilinmiyorsa null */
  cost_snapshot: string | null
}

export type CustomerTermsRow = {
  id: string
  company_id: string
  customer_id: string
  pricelist_id: string | null
  max_discount: string | null
  invoice_policy: InvoicePolicy | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

export type LostReasonRow = {
  id: string
  company_id: string
  code: string
  name: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type SettingsRow = {
  id: string
  company_id: string
  quotation_validity_days: number
  default_invoice_policy: InvoicePolicy
  discount_levels: number
  credit_check: 'off' | 'warn' | 'block'
  delivery_tolerance: string
  show_margin: number
  deliver_without_stock: number
  follow_up_days: number
  version: number
  updated_at: string
}

/** Sevk ya da fatura hareketi: kaynak belge × sipariş satırı. */
export type MoveRow = {
  id: string
  company_id: string
  order_id: string
  order_line_id: string
  kind: 'delivery' | 'invoice'
  source_type: string
  source_id: string
  source_no: string
  qty: string
  is_cancelled: number
  created_at: string
  updated_at: string
}

export type ReturnReasonRow = LostReasonRow

export type ReturnRow = {
  id: string
  company_id: string
  number: string
  order_id: string
  customer_id: string
  sales_rep_user_id: string | null
  reason_id: string | null
  return_date: string
  refund_method: 'credit_note' | 'replacement'
  status: 'draft' | 'confirmed' | 'cancelled'
  notes: string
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
  variant_id: string | null
  description: string
  qty: string
  uom_code: string | null
  condition: 'resellable' | 'damaged'
  sequence: number
}

/** Kesinleşmiş iade faturası × sipariş satırı. */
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

export interface SalesTables {
  readonly credits: ScopedTable<CreditRow>
  readonly quotations: ScopedTable<QuotationRow>
  readonly quotationLines: ScopedTable<LineRow>
  readonly orders: ScopedTable<OrderRow>
  readonly orderLines: ScopedTable<OrderLineRow>
  readonly terms: ScopedTable<CustomerTermsRow>
  readonly lostReasons: ScopedTable<LostReasonRow>
  readonly settings: ScopedTable<SettingsRow>
  readonly moves: ScopedTable<MoveRow>
  readonly returnReasons: ScopedTable<ReturnReasonRow>
  readonly returns: ScopedTable<ReturnRow>
  readonly returnLines: ScopedTable<ReturnLineRow>
  teams: ScopedTable<TeamRow>
  teamLines: ScopedTable<TeamLineRow>
  targets: ScopedTable<TargetRow>
  targetLines: ScopedTable<TargetLineRow>
  discountAgreements: ScopedTable<DiscountAgreementRow>
  // atlas:table-types
}
