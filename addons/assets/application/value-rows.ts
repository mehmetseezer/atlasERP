/** Yeniden değerleme ve sayım belgelerinin kalıcı hâli */
export type RevaluationRow = {
  id: string
  company_id: string
  number: string
  period: string
  rate: string
  class_id: string | null
  cost_increase: string | null
  accumulated_increase: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type CountRow = {
  id: string
  company_id: string
  number: string
  counted_on: string
  location_id: string | null
  counter_user_id: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}
