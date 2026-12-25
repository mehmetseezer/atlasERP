/** Zaman kayıtları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { userNames } from './panel-names.ts'
import { ProjectPanel, TaskPanel } from '../../contracts/index.ts'
import { FindTimesheetsForPanel } from '../../application/timesheet-panels.ts'

export function registerTimesheetPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ProjectPanel, {
    id: 'timesheet-project-panel',
    title: 'Zaman kayıtları',
    template: 'project::timesheets/_panel',
    permission: 'project.timesheet.read',
    async load(input, ctx) {
      const value = input.projectId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTimesheetsForPanel, { field: 'projectId', value })
      if (!rows.length) return undefined
      const name = await userNames(ctx.queries)
      return { rows: rows.map((r) => ({ ...r, person: name(r.userId) })) }
    },
  })
  extensions.panel(TaskPanel, {
    id: 'timesheet-task-panel',
    title: 'Zaman kayıtları',
    template: 'project::timesheets/_panel',
    permission: 'project.timesheet.read',
    async load(input, ctx) {
      const value = input.taskId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTimesheetsForPanel, { field: 'taskId', value })
      if (!rows.length) return undefined
      const name = await userNames(ctx.queries)
      return { rows: rows.map((r) => ({ ...r, person: name(r.userId) })) }
    },
  })
}
