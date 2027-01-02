/**
 * Aktiviteler: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_CRM_ACTIVITY_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import type { ActivityRow } from './activity.ts'
import { closedSubjects } from './follow-ups.ts'
import type { CrmTables } from './tables.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendActivityReminders = defineCommand<Record<string, never>, { readonly sent: number }>('crm.send-activity-reminders.v1')
const Job = defineJob<void>('crm.activity-reminders')
const UPDATE = { permission: 'crm.activity.update' } as const
const RESOURCE = 'crm.activity'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<ActivityRow>
  readonly to: (row: ActivityRow) => ReadonlyArray<string | null>
  /** Boşsa bütün durumlar */
  readonly states: readonly string[]
}
export const activityReminderRules: readonly Rule[] = translated([
  {
    id: 'due',
    title: 'Bugünkü aktiviteniz',
    days: 0,
    on: (date) => ({ due_on: date }),
    to: (r) => [r.owner_id],
    states: ['planned'],
  },
])

export function activityReminderCommandHandlers(t: Pick<CrmTables, 'activities' | 'leads' | 'opportunities'>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendActivityReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of activityReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        const rows = (await t.activities.find(rule.on(date))).filter((row) => !rule.states.length || rule.states.includes(row.status))
        // Elenen adayın ve kaybedilen fırsatın kalan işi hatırlatılmaz.
        const closed = await closedSubjects(t, rows)
        for (const row of rows) {
          if (closed.has(row.opportunity_id ?? row.lead_id ?? '')) continue
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: row.subject,
            link: `/crm/activities/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const activityReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendActivityReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'crm.activity-reminders', job: Job, cron }),
}
