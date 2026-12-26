/** Kıdem karşılığının kalıcı hâli */
export type SeveranceProvisionRow = {
  id: string
  company_id: string
  number: string
  month: string
  leaver_rate: string
  notes: string
  status: 'draft' | 'posted'
  previous_id: string | null
  total: string
  previous_total: string
  reverse_reason: string
  version: number
  created_at: string
  updated_at: string
}
export type SeveranceProvisionLineRow = {
  id: string
  company_id: string
  provision_id: string
  employee_id: string
  employee_no: string
  employee_name: string
  cost_center: string
  hired_on: string
  years: number
  days: number
  wage: string
  liability: string
  provision: string
}
