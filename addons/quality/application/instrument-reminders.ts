/**
 * Ölçüm aletleri: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_QUALITY_INSTRUMENT_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { InstrumentRow } from './rows.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendInstrumentReminders = defineCommand<Record<string, never>, { readonly sent: number }>('quality.send-instrument-reminders.v1')
const Job = defineJob<void>('quality.instrument-reminders')
const UPDATE = { permission: 'quality.instrument.update' } as const
const RESOURCE = 'quality.instrument'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<InstrumentRow>
  readonly to: (row: InstrumentRow) => ReadonlyArray<string | null>
}
export const instrumentReminderRules: readonly Rule[] = translated([
  {
    id: 'due',
    title: 'Kalibrasyon tarihi yaklaşıyor',
    days: 7,
    on: (date) => ({ next_due_on: date }),
    to: (r) => [r.responsible_id],
  },
])

export function instrumentReminderCommandHandlers(table: ScopedTable<InstrumentRow>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendInstrumentReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of instrumentReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: [row.code, row.name].filter(Boolean).join(' · '),
            link: `/quality/instruments/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const instrumentReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendInstrumentReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'quality.instrument-reminders', job: Job, cron }),
}
