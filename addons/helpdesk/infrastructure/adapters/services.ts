/** Bilet kurallarının başka modüllerden okuduğu bilgiler. hr isteğe bağlıdır. */
import { AuthorizationError, NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListColleagues } from '@atlas/addon-base/contracts'
import { FindContactByEmail, GetPartner } from '@atlas/addon-contacts/contracts'
import { GetWorkCalendar, ListAbsentUsers } from '@atlas/addon-hr/contracts'
import type { HelpdeskServices } from '../../application/rows.ts'
import { weekdays } from '../../domain/sla.ts'

export const helpdeskServices = (bus: () => QueryBus, hrReady: () => boolean): Omit<HelpdeskServices, 'projects'> => ({
  calendar: async (from, to) => (hrReady() ? bus().ask(GetWorkCalendar, { from, to }) : weekdays(from, to)),
  absent: async (date) => new Set(hrReady() ? await bus().ask(ListAbsentUsers, { date }) : []),
  colleagues: async () => new Map((await bus().ask(ListColleagues, {})).map((u) => [u.id, u.name])),
  async groupOf(partnerId) {
    try {
      return (await bus().ask(GetPartner, { id: partnerId })).groupId
    } catch (error) {
      // Varlık denetimi ayrıdır; cariyi göremeyen kullanıcıda gruba bağlı politika uygulanmaz.
      if (error instanceof AuthorizationError || error instanceof NotFoundError) return null
      throw error
    }
  },
  contactByEmail: (email) => bus().ask(FindContactByEmail, { email }),
})
