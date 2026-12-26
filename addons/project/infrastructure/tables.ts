import type { RegisterContext } from '@atlas/sdk'
import type { ProjectTables } from '../application/tables.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { ProjectRow } from '../application/project.ts'
import type { MemberRow } from '../application/member.ts'
import type { TaskStatusRow } from '../application/task-status.ts'
import type { TaskRow } from '../application/task.ts'
import type { TimesheetRow } from '../application/timesheet.ts'
import type { TaskLinkRow } from '../application/task-link.ts'
import type { MilestoneRow } from '../application/milestone.ts'
import type { ProgressBillRow } from '../application/progress-bill.ts'
import type { ExpenseRow } from '../application/expense.ts'
// atlas:row-imports

export function projectTables(data: RegisterContext['data']): ProjectTables {
  return {
    settings: data.table<SettingsRow>('project_settings'),
    projects: data.table<ProjectRow>('project_projects'),
    members: data.table<MemberRow>('project_members'),
    taskStatuses: data.table<TaskStatusRow>('project_task_statuses'),
    tasks: data.table<TaskRow>('project_tasks'),
    timesheets: data.table<TimesheetRow>('project_timesheets'),
    taskLinks: data.table<TaskLinkRow>('project_task_links'),
    milestones: data.table<MilestoneRow>('project_milestones'),
    progressBills: data.table<ProgressBillRow>('project_progress_bills'),
    expenses: data.table<ExpenseRow>('project_expenses'),
    // atlas:tables
  }
}
