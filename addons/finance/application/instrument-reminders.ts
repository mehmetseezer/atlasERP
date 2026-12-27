/**
 * Çek/senet vade uyarısı (Modül Kitapçığı finance, "Bildirimler"): her sabah, vadesine ayarlanan gün sayısı
 * (varsayılan 3) kalan evrak için sorumlusuna tek bildirim gider.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import {
  defineCommand,
  defineJob,
  type CommandHandlerRegistration,
  type JobRegistration,
  type ScheduleRegistration,
} from '@atlas/sdk'
import { HELD_STATES } from '../domain/instrument.ts'
import { today, type FinanceDeps } from './deps.ts'
import type { InstrumentRow } from './rows.ts'
import { loadSettings } from './settings.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendInstrumentReminders = defineCommand<Record<string, never>, { readonly sent: number }>(
  'finance.send-instrument-reminders.v1'
)
const Job = defineJob<void>('finance.instrument-reminders')
const DAY = 86_400_000

export function instrumentReminderHandlers(deps: FinanceDeps) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendInstrumentReminders,
    access: { permission: 'finance.instrument.manage' },
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system')
        throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const { instrumentNoticeDays: days, instrumentOwnerUserId: owner } = await loadSettings(deps)
      if (!days) return { sent: 0 }
      const due = new Date(Date.parse(today(ctx)) + days * DAY).toISOString().slice(0, 10)
      const rows = await deps.t.instruments.select({
        where: { due_date: due, state: { in: [...HELD_STATES, 'issued'] } },
      })
      const byUser = new Map<string, InstrumentRow[]>()
      for (const r of rows) {
        const user = owner ?? r.created_by
        if (user) byUser.set(user, [...(byUser.get(user) ?? []), r])
      }
      let sent = 0
      for (const [user, list] of byUser) {
        const received = list.filter((r) => r.direction === 'received').length
        const parts = [received ? __('{received} alınan', { received }) : '', list.length - received ? `${list.length - received} verilen` : '']
        sent += await ctx.notifications.notify([user], {
          kind: 'finance.instrument-due',
          title: sourceText('Vadesine {days} gün kalan çek/senet: {Boolean}', { days, Boolean: parts.filter(Boolean).join(', ') }),
          body: list
            .slice(0, 5)
            .map((r) => `${r.serial_no} · ${r.amount} ${r.currency_code}`)
            .join('; '),
          link: '/finance/reports/instruments',
        })
      }
      return { sent }
    },
  }
  return [send]
}

export const instrumentReminders: {
  readonly job: JobRegistration<void>
  readonly schedule: (cron: string) => ScheduleRegistration
} = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendInstrumentReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'finance.instrument-reminders', job: Job, cron }),
}
