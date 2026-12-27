/** Bilete harcanan sürenin projeye yazılması (kabul 5). Komut çağıranın transaction'ına katılır; project isteğe bağlıdır. */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { DeleteTimesheet, ListProjects, LogTime } from '@atlas/addon-project/contracts'
import type { TicketProjects } from '../../application/rows.ts'

async function explain<T>(message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthorizationError) throw new AuthorizationError(message, { cause: error })
    throw error
  }
}

export const ticketProjects = (bus: () => QueryBus, commands: () => CommandBus, ready: () => boolean): TicketProjects => ({
  ready,
  async open() {
    try {
      return (await bus().ask(ListProjects, {}))
        .filter((p) => p.status !== 'done' && p.status !== 'cancelled')
        .map((p) => ({ id: p.id, label: [p.code, p.name].filter(Boolean).join(' · '), partnerId: p.partnerId }))
    } catch (error) {
      // Projeleri göremeyen temsilcide liste boş kalır; bilet yine açılır.
      if (error instanceof AuthorizationError) return []
      throw error
    }
  },
  log: async (entry) =>
    (await explain(__('Bilet bir projeye bağlı; süre yazmak için rolünüzde "project.timesheet.create" izni de olmalı.'), () => commands().dispatch(LogTime, { ...entry, source: 'helpdesk' }))).id,
  async remove(entryId) {
    try {
      await explain(__('Süre projeye de yazılmış; silmek için rolünüzde "project.timesheet.delete" izni de olmalı.'), () => commands().dispatch(DeleteTimesheet, { id: entryId }))
    } catch (error) {
      // Projeden önce silinmiş olabilir.
      if (!(error instanceof NotFoundError)) throw error
    }
  },
})
