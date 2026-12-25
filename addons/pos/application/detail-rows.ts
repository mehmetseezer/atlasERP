/** Kasa ekranının yazdığı ayrıntı tablolarının satırları (0008_create_pos_details.sql). */
import type { PaymentMethod } from '../domain/shift.ts'

export type ReceiptLineRow = {
  id: string
  company_id: string
  receipt_id: string
  sequence: number
  variant_id: string
  barcode: string
  code: string
  name: string
  qty: string
  uom_code: string
  unit_price: string
  discount_rate: string
  discount: string
  tax_id: string
  tax_rate: string
  net: string
  tax: string
  total: string
  original_line_id: string
  /** JSON [{ code, qty }] */
  lots: string
}
export type PaymentRow = {
  id: string
  company_id: string
  receipt_id: string
  method: PaymentMethod
  amount: string
  tendered: string | null
  card_last4: string
  auth_code: string
  gift_card_id: string
}
export type CashMoveRow = {
  id: string
  company_id: string
  shift_id: string
  direction: 'in' | 'out'
  amount: string
  reason: string
  created_by: string | null
  created_at: string
}
export type CashierPinRow = {
  id: string
  company_id: string
  hash: string
  failures: number
  locked_until: string
  updated_at: string
}
export type ApprovalRow = {
  id: string
  company_id: string
  store_id: string
  purpose: 'discount' | 'return' | 'difference'
  manager_user_id: string
  requested_by: string
  expires_at: string
  used_at: string
}
