/** Resmî tatiller İK modülünden okunur (isteğe bağlı): kurulu değilse ya da izin yoksa tatil hesaba katılmaz. */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListHolidays } from '@atlas/addon-hr/contracts'
import type { Calendar } from '../../application/ports.ts'

export const calendar = (bus: () => QueryBus, available: (id: string) => boolean): Calendar => ({
  async holidays() {
    if (!available('hr')) return { known: false, days: new Map() }
    try {
      return { known: true, days: new Map((await bus().ask(ListHolidays, {})).map((h) => [h.date, h.halfDay ? 'half' : 'full'])) }
    } catch (error) {
      if (error instanceof AuthorizationError) return { known: false, days: new Map() }
      throw error
    }
  },
})
