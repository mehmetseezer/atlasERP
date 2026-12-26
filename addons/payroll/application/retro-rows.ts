/** Fark bordrosunun kalıcı hâli */
export type RetroRunRow = {
  id: string
  company_id: string
  number: string
  from_month: string
  to_month: string
  reason: string
  status: 'draft' | 'approved'
  period_id: string | null
  skipped: string
  gross_total: string
  version: number
  created_at: string
  updated_at: string
}
export type RetroPersonRow = { id: string; company_id: string; run_id: string; employee_id: string; employee_no: string; employee_name: string; old_wage: string; new_wage: string }
export type RetroLineRow = {
  id: string
  company_id: string
  run_id: string
  employee_id: string
  month: string
  paid: string
  settled: string
  gross: string
  sgk_base: string
  sgk_employee: string
  unemployment_employee: string
  sgk_employer: string
  unemployment_employer: string
}
