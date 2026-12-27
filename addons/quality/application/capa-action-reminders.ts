/**
 * DÖF aksiyonları: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_QUALITY_CAPA_ACTION_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { CapaActionRow } from './rows.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendCapaActionReminders = defineCommand<Record<string, never>, { readonly sent: number }>('quality.send-capa-action-reminders.v1')
const Job = defineJob<void>('quality.capa-action-reminders')
const UPDATE = { permission: 'quality.capa-action.update' } as const
const RESOURCE = 'quality.capa-action'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<CapaActionRow>
  readonly to: (row: CapaActionRow) => ReadonlyArray<string | null>
  /** Boşsa bütün durumlar */
  readonly states: readonly string[]
}
export const capaActionReminderRules: readonly Rule[] = translated([
  {
    id: 'due',
    title: 'DÖF aksiyonunun termini yaklaşıyor',
    days: 3,
    on: (date) => ({ due_on: date }),
    to: (r) => [r.owner_id],
    states: ['open'],
  },
])

export function capaActionReminderCommandHandlers(table: ScopedTable<CapaActionRow>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendCapaActionReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of capaActionReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {
          if (rule.states.length && !rule.states.includes(row.status)) continue
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: row.subject,
            link: `/quality/capa-actions/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const capaActionReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendCapaActionReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'quality.capa-action-reminders', job: Job, cron }),
}
