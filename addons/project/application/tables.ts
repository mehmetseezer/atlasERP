import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { ProjectRow } from './project.ts'
import type { MemberRow } from './member.ts'
import type { TaskStatusRow } from './task-status.ts'
import type { TaskRow } from './task.ts'
import type { TimesheetRow } from './timesheet.ts'
// atlas:row-imports

export interface ProjectTables {
  settings: ScopedTable<SettingsRow>
  projects: ScopedTable<ProjectRow>
  members: ScopedTable<MemberRow>
  taskStatuses: ScopedTable<TaskStatusRow>
  tasks: ScopedTable<TaskRow>
  timesheets: ScopedTable<TimesheetRow>
  // atlas:table-types
}
