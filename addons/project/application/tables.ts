import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { ProjectRow } from './project.ts'
import type { MemberRow } from './member.ts'
import type { TaskStatusRow } from './task-status.ts'
import type { TaskRow } from './task.ts'
import type { TimesheetRow } from './timesheet.ts'
import type { TaskLinkRow } from './task-link.ts'
import type { MilestoneRow } from './milestone.ts'
import type { ProgressBillRow } from './progress-bill.ts'
import type { ExpenseRow } from './expense.ts'
// atlas:row-imports

export interface ProjectTables {
  settings: ScopedTable<SettingsRow>
  projects: ScopedTable<ProjectRow>
  members: ScopedTable<MemberRow>
  taskStatuses: ScopedTable<TaskStatusRow>
  tasks: ScopedTable<TaskRow>
  timesheets: ScopedTable<TimesheetRow>
  taskLinks: ScopedTable<TaskLinkRow>
  milestones: ScopedTable<MilestoneRow>
  progressBills: ScopedTable<ProgressBillRow>
  expenses: ScopedTable<ExpenseRow>
  // atlas:table-types
}
