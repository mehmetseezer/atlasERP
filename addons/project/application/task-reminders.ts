/**
 * Görevler: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_PROJECT_TASK_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import type { ProjectAppTables, TaskRow } from './rows.ts'
import { isClosed } from './time.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendTaskReminders = defineCommand<Record<string, never>, { readonly sent: number }>('project.send-task-reminders.v1')
const Job = defineJob<void>('project.task-reminders')
const UPDATE = { permission: 'project.task.update' } as const
const RESOURCE = 'project.task'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<TaskRow>
  readonly to: (row: TaskRow) => ReadonlyArray<string | null>
}
export const taskReminderRules: readonly Rule[] = translated([
  {
    id: 'due',
    title: 'Görevin termini yarın',
    days: 1,
    on: (date) => ({ planned_end: date }),
    to: (r) => [r.assignee_id],
  },
  {
    id: 'overdue',
    title: 'Görevin termini geçti',
    days: -1,
    on: (date) => ({ planned_end: date }),
    to: (r) => [r.assignee_id],
  },
])

export function taskReminderCommandHandlers(t: Pick<ProjectAppTables, 'projects' | 'tasks' | 'taskStatuses'>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendTaskReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      // Biten görevin ve kapanan projenin termini hatırlatılmaz.
      const done = new Set((await t.taskStatuses.find({ is_done: 1 })).map((s) => s.id))
      const closed = new Set((await t.projects.find({})).filter(isClosed).map((p) => p.id))
      let sent = 0
      for (const rule of taskReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await t.tasks.find(rule.on(date))) {
          if (done.has(row.status_id ?? '') || closed.has(row.project_id)) continue
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: [row.number, row.name].filter(Boolean).join(' · '),
            link: `/project/tasks/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const taskReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendTaskReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'project.task-reminders', job: Job, cron }),
}
