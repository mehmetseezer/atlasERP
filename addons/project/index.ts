/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { projectTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { projectCommandHandlers, projectQueryHandlers } from './application/project.ts'
import { projectRefs } from './infrastructure/adapters/project-refs.ts'
import { projectLinkQueryHandlers } from './application/project-links.ts'
import { projectLinks } from './infrastructure/adapters/project-links.ts'
import { projectPanelQueryHandlers } from './application/project-panels.ts'
import { registerProjectPanels } from './infrastructure/adapters/project-panels.ts'
import { projectReportQueryHandlers } from './application/project-reports.ts'
import { ProjectPanel } from './contracts/project.ts'
import { ProjectCreatedV1, parseProjectCreatedV1 } from './contracts/events/project-created.v1.ts'
import { ProjectClosedV1, parseProjectClosedV1 } from './contracts/events/project-closed.v1.ts'
import { projectReminderCommandHandlers, projectReminders } from './application/project-reminders.ts'
import { projectExtraQueryHandlers } from './application/project-extras.ts'
import { memberCommandHandlers, memberQueryHandlers } from './application/member.ts'
import { memberRefs } from './infrastructure/adapters/member-refs.ts'
import { memberLinkQueryHandlers } from './application/member-links.ts'
import { memberLinks } from './infrastructure/adapters/member-links.ts'
import { memberPanelQueryHandlers } from './application/member-panels.ts'
import { registerMemberPanels } from './infrastructure/adapters/member-panels.ts'
import { memberExtraQueryHandlers } from './application/member-extras.ts'
import { taskStatusCommandHandlers, taskStatusQueryHandlers } from './application/task-status.ts'
import { taskStatusRefs } from './infrastructure/adapters/task-status-refs.ts'
import { TaskSequence, taskCommandHandlers, taskQueryHandlers } from './application/task.ts'
import { taskRefs } from './infrastructure/adapters/task-refs.ts'
import { taskLinkQueryHandlers } from './application/task-links.ts'
import { taskLinks } from './infrastructure/adapters/task-links.ts'
import { taskPanelQueryHandlers } from './application/task-panels.ts'
import { registerTaskPanels } from './infrastructure/adapters/task-panels.ts'
import { taskReportQueryHandlers } from './application/task-reports.ts'
import { TaskPanel } from './contracts/task.ts'
import { taskReminderCommandHandlers, taskReminders } from './application/task-reminders.ts'
import { taskExtraQueryHandlers } from './application/task-extras.ts'
import { timesheetCommandHandlers, timesheetQueryHandlers } from './application/timesheet.ts'
import { timesheetRefs } from './infrastructure/adapters/timesheet-refs.ts'
import { timesheetLinkQueryHandlers } from './application/timesheet-links.ts'
import { timesheetLinks } from './infrastructure/adapters/timesheet-links.ts'
import { timesheetPanelQueryHandlers } from './application/timesheet-panels.ts'
import { registerTimesheetPanels } from './infrastructure/adapters/timesheet-panels.ts'
import { timesheetReportQueryHandlers } from './application/timesheet-reports.ts'
import { timesheetExtraQueryHandlers } from './application/timesheet-extras.ts'
import { billingCommandHandlers, billingQueryHandlers } from './application/billing.ts'
import { budgetQueryHandlers } from './application/budget.ts'
import { lookupQueryHandlers } from './application/queries.ts'
import { timesheetWeekCommandHandlers, timesheetWeekQueryHandlers } from './application/timesheet-week.ts'
import { projectInvoicing, registerFinanceEvents } from './infrastructure/adapters/finance.ts'
import { TaskDoneV1, parseTaskDoneV1 } from './contracts/events/task-done.v1.ts'
import { TimesheetApprovedV1, parseTimesheetApprovedV1 } from './contracts/events/timesheet-approved.v1.ts'
import { overviewPageQueryHandler } from './infrastructure/adapters/overview-page.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined
let financeReady: (() => boolean) | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('project modülü henüz hazır değil')
      return queryBus
    }
    // Fatura taslağını finance aynı transaction'da açar; komut yolu boot'ta bağlanır.
    const commandsBus = () => {
      if (!commandBus) throw new Error('project modülü henüz hazır değil')
      return commandBus
    }
    const invoicing = projectInvoicing(bus, commandsBus, () => financeReady?.() ?? false)
    const t = projectTables(ctx.data)
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...projectCommandHandlers(t, projectRefs(bus)),
      ...projectReminderCommandHandlers(t.projects),
      ...memberCommandHandlers(t, memberRefs(t, bus)),
      ...taskStatusCommandHandlers(t, taskStatusRefs(t)),
      ...taskCommandHandlers(t, taskRefs(t, bus)),
      ...taskReminderCommandHandlers(t),
      ...timesheetCommandHandlers(t, timesheetRefs(t, bus)),
      ...timesheetWeekCommandHandlers(t),
      ...billingCommandHandlers(t, invoicing),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
      ...projectQueryHandlers(t),
      ...projectLinkQueryHandlers(projectLinks(bus)),
      ...projectPanelQueryHandlers(t),
      ...projectReportQueryHandlers(t),
      ...projectExtraQueryHandlers(t),
      ...memberQueryHandlers(t),
      ...memberLinkQueryHandlers(memberLinks(bus)),
      ...memberPanelQueryHandlers(t),
      ...memberExtraQueryHandlers(t),
      ...taskStatusQueryHandlers(t.taskStatuses),
      ...taskQueryHandlers(t),
      ...taskLinkQueryHandlers(taskLinks(bus)),
      ...taskPanelQueryHandlers(t),
      ...taskReportQueryHandlers(t),
      ...taskExtraQueryHandlers(t),
      ...timesheetQueryHandlers(t),
      ...timesheetLinkQueryHandlers(timesheetLinks(bus)),
      ...timesheetPanelQueryHandlers(t),
      ...timesheetReportQueryHandlers(t),
      ...timesheetExtraQueryHandlers(t),
      ...timesheetWeekQueryHandlers(t),
      ...billingQueryHandlers(t, invoicing),
      ...budgetQueryHandlers(t),
      ...lookupQueryHandlers(t),
      overviewPageQueryHandler(bus),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.extensions.declare(ProjectPanel)
    registerProjectPanels(ctx.extensions)
    ctx.events.publish.register({ event: ProjectCreatedV1, validate: parseProjectCreatedV1 })
    ctx.events.publish.register({ event: ProjectClosedV1, validate: parseProjectClosedV1 })
    ctx.customFields.target({ type: 'project.project', label: 'Proje' })
    ctx.jobs.register(projectReminders.job as never)
    ctx.jobs.schedule(projectReminders.schedule(process.env.ATLAS_PROJECT_PROJECT_REMINDERS_CRON || '0 8 * * *'))
    registerMemberPanels(ctx.extensions)
    ctx.sequences.define(TaskSequence)
    ctx.extensions.declare(TaskPanel)
    registerTaskPanels(ctx.extensions)
    ctx.customFields.target({ type: 'project.task', label: 'Görev' })
    ctx.jobs.register(taskReminders.job as never)
    ctx.jobs.schedule(taskReminders.schedule(process.env.ATLAS_PROJECT_TASK_REMINDERS_CRON || '0 8 * * *'))
    registerTimesheetPanels(ctx.extensions)
    ctx.customFields.target({ type: 'project.timesheet', label: 'Zaman kaydı' })
    ctx.events.publish.register({ event: TaskDoneV1, validate: parseTaskDoneV1 })
    ctx.events.publish.register({ event: TimesheetApprovedV1, validate: parseTimesheetApprovedV1 })
    registerFinanceEvents(ctx.events.subscribe)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
    void t
  },
  boot(ctx) {
    queryBus = ctx.queries
    commandBus = ctx.commands
    financeReady = () => ctx.isModuleAvailable('finance')
    ctx.logger.info('project modülü hazır')
  },
})
