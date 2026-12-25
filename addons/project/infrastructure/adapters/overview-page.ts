/** Proje özeti sayfasının kaynakları kendi modüllerinin sorgularıyla okunur (üreten: atlas make:page). */
import { readPage, type PageData, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { ListProjects, ListTaskStatuses, ListTasks, ListTimesheets, ReadOverviewPage } from '../../contracts/index.ts'

export const overviewPageQueryHandler = (bus: () => QueryBus): QueryHandlerRegistration<Record<string, never>, PageData> => ({
  query: ReadOverviewPage,
  access: { permission: 'project.overview-page.read' },
  handle: () =>
    readPage({
      project: () => bus().ask(ListProjects, {}),
      task: () => bus().ask(ListTasks, {}),
      'task-status': () => bus().ask(ListTaskStatuses, {}),
      timesheet: () => bus().ask(ListTimesheets, {}),
      'base.user': () => bus().ask(BaseListUsers, {}),
    }),
})
