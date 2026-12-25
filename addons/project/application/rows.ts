/**
 * Satır tipleri ve kuralların birlikte kullandığı tablolar. Proje, görev ve zaman kuralları birbirinin tablosunu
 * okur; tipler burada durunca dosyalar döngüyle import etmez.
 */
import type { ScopedTable } from '@atlas/sdk'
import type { SettingsRow } from './settings.ts'

export type ProjectRow = {
  id: string
  company_id: string
  code: string
  name: string
  partner_id: string | null
  billing_type: string
  manager_user_id: string
  privacy: string
  start_date: string | null
  end_date: string | null
  budget_hours: string | null
  budget_amount: string | null
  currency_code: string
  hourly_rate: string | null
  tax_id: string | null
  description: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type MemberRow = {
  id: string
  company_id: string
  project_id: string
  user_id: string
  role: string
  bill_rate: string | null
  cost_rate: string | null
  version: number
  created_at: string
  updated_at: string
}

export type TaskStatusRow = {
  id: string
  company_id: string
  code: string
  name: string
  sequence: number
  is_done: number
  project_id: string | null
  version: number
  created_at: string
  updated_at: string
}

export type TaskRow = {
  id: string
  company_id: string
  number: string
  name: string
  project_id: string
  parent_id: string | null
  status_id: string | null
  assignee_id: string | null
  priority: string
  planned_start: string | null
  planned_end: string | null
  estimate_hours: string | null
  billable: number
  description: string
  version: number
  created_at: string
  updated_at: string
}

export type TimesheetRow = {
  id: string
  company_id: string
  project_id: string
  task_id: string | null
  user_id: string
  work_date: string
  hours: string
  billable: number
  description: string
  source: string
  bill_rate: string | null
  /** Onay anındaki saatlik maliyet; yalnızca maliyet iznine açık özetlerde kullanılır, kayıtta gösterilmez. */
  cost_rate: string | null
  invoice_id: string
  reject_reason: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

/** Görünürlük kuralının baktığı tablolar */
export interface AccessTables {
  readonly projects: ScopedTable<ProjectRow>
  readonly members: ScopedTable<MemberRow>
}
export interface ProjectAppTables extends AccessTables {
  readonly settings: ScopedTable<SettingsRow>
  readonly taskStatuses: ScopedTable<TaskStatusRow>
  readonly tasks: ScopedTable<TaskRow>
  readonly timesheets: ScopedTable<TimesheetRow>
}
