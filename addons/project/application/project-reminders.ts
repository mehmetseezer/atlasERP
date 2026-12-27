/**
 * Projeler: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_PROJECT_PROJECT_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { ProjectRow } from './project.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendProjectReminders = defineCommand<Record<string, never>, { readonly sent: number }>('project.send-project-reminders.v1')
const Job = defineJob<void>('project.project-reminders')
const UPDATE = { permission: 'project.project.update' } as const
const RESOURCE = 'project.project'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<ProjectRow>
  readonly to: (row: ProjectRow) => ReadonlyArray<string | null>
  /** Boşsa bütün durumlar */
  readonly states: readonly string[]
}
export const projectReminderRules: readonly Rule[] = translated([
  {
    id: 'ending',
    title: 'Projenin bitişine 7 gün kaldı',
    days: 7,
    on: (date) => ({ end_date: date }),
    to: (r) => [r.manager_user_id],
    states: ['active'],
  },
])

export function projectReminderCommandHandlers(table: ScopedTable<ProjectRow>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendProjectReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of projectReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {
          if (rule.states.length && !rule.states.includes(row.status)) continue
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: [row.code, row.name].filter(Boolean).join(' · '),
            link: `/project/projects/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const projectReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendProjectReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'project.project-reminders', job: Job, cron }),
}
