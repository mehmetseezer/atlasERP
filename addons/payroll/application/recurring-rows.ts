/** Her ay süren ödeme ya da kesintinin kalıcı hâli */
export type RecurringItemRow = {
  id: string
  company_id: string
  employee_id: string
  item_id: string
  amount: string
  basis: string
  from_month: string
  to_month: string | null
  note: string
  version: number
  created_at: string
  updated_at: string
}
