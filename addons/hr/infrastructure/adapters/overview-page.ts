/** İK panosu sayfasının kaynakları kendi modüllerinin sorgularıyla okunur (üreten: atlas make:page). */
import { readPage, type PageData, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListDepartments, ListEmployees, ListEmployments, ListLeaveRequests, ListLeaveTypes, ListPositions, ReadOverviewPage } from '../../contracts/index.ts'

export const overviewPageQueryHandler = (bus: () => QueryBus): QueryHandlerRegistration<Record<string, never>, PageData> => ({
  query: ReadOverviewPage,
  access: { permission: 'hr.overview-page.read' },
  handle: () =>
    readPage({
      department: () => bus().ask(ListDepartments, {}),
      employee: () => bus().ask(ListEmployees, {}),
      employment: () => bus().ask(ListEmployments, {}),
      'leave-request': () => bus().ask(ListLeaveRequests, {}),
      'leave-type': () => bus().ask(ListLeaveTypes, {}),
      position: () => bus().ask(ListPositions, {}),
    }),
})
