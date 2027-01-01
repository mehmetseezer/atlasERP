/** logistics_trip_advances satırı */
export type TripAdvanceRow = {
  id: string
  company_id: string
  trip_id: string
  payee: 'driver' | 'carrier'
  paid_on: string
  amount: string
  note: string
  payment_id: string | null
  created_at: string
}
