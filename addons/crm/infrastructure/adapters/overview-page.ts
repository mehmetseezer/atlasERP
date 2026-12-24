/** CRM panosu sayfasının kaynakları kendi modüllerinin sorgularıyla okunur (üreten: atlas make:page). */
import { readPage, type PageData, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListUsers as BaseListUsers } from '@atlas/addon-base/contracts'
import { ListPartners as ContactsListPartners } from '@atlas/addon-contacts/contracts'
import { ListActivities, ListLeads, ListOpportunities, ListSources, ListStages, ReadOverviewPage } from '../../contracts/index.ts'

export const overviewPageQueryHandler = (bus: () => QueryBus): QueryHandlerRegistration<Record<string, never>, PageData> => ({
  query: ReadOverviewPage,
  access: { permission: 'crm.overview-page.read' },
  handle: () =>
    readPage({
      activity: () => bus().ask(ListActivities, {}),
      lead: () => bus().ask(ListLeads, {}),
      opportunity: () => bus().ask(ListOpportunities, {}),
      source: () => bus().ask(ListSources, {}),
      stage: () => bus().ask(ListStages, {}),
      'base.user': () => bus().ask(BaseListUsers, {}),
      'contacts.partner': () => bus().ask(ContactsListPartners, {}),
    }),
})
