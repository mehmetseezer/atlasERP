/** hr opsiyonel bağımlılığı: tatil günleri ve onaylı izinler kapasiteyi düşürür. */
import type { QueryBus } from '@atlas/sdk'
import { GetWorkCalendar, ListAbsentUsers } from '@atlas/addon-hr/contracts'
import type { Calendar } from '../../application/capacity.ts'

export const staffCalendar = (bus: () => QueryBus, available: () => boolean): Calendar => ({
  async work(from, to) {
    if (!available()) return new Map()
    return new Map((await bus().ask(GetWorkCalendar, { from, to })).map((d) => [d.date, d.work]))
  },
  async absent(dates) {
    if (!available()) return new Map()
    return new Map(await Promise.all(dates.map(async (date) => [date, await bus().ask(ListAbsentUsers, { date })] as const)))
  },
})
