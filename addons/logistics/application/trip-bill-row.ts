/** logistics_trip_bills satırı */
export type TripBillRow = {
  id: string
  company_id: string
  trip_id: string
  invoice_id: string
  kind: 'purchase' | 'purchase_return'
  state: 'draft' | 'posted'
  number: string
  amount: string
  linked: number
  created_at: string
  updated_at: string
}
