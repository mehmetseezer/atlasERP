/**
 * DÖF kayıtları: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_QUALITY_CAPA_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { CapaRow } from './rows.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendCapaReminders = defineCommand<Record<string, never>, { readonly sent: number }>('quality.send-capa-reminders.v1')
const Job = defineJob<void>('quality.capa-reminders')
const UPDATE = { permission: 'quality.capa.update' } as const
const RESOURCE = 'quality.capa'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<CapaRow>
  readonly to: (row: CapaRow) => ReadonlyArray<string | null>
  /** Boşsa bütün durumlar */
  readonly states: readonly string[]
}
export const capaReminderRules: readonly Rule[] = translated([
  {
    id: 'due',
    title: 'DÖF termini yaklaşıyor',
    days: 3,
    on: (date) => ({ due_on: date }),
    to: (r) => [r.owner_id],
    states: ['open', 'analysis', 'action'],
  },
  {
    id: 'check',
    title: 'DÖF etkinlik kontrolü bugün',
    days: 0,
    on: (date) => ({ check_on: date }),
    to: (r) => [r.owner_id],
    states: ['verification'],
  },
])

export function capaReminderCommandHandlers(table: ScopedTable<CapaRow>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendCapaReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of capaReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {
          if (rule.states.length && !rule.states.includes(row.status)) continue
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: [row.number, row.subject].filter(Boolean).join(' · '),
            link: `/quality/capas/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const capaReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendCapaReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'quality.capa-reminders', job: Job, cron }),
}
