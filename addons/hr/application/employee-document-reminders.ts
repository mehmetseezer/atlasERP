/**
 * Personel belgeleri: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_HR_EMPLOYEE_DOCUMENT_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { EmployeeDocumentRow } from './employee-document.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendEmployeeDocumentReminders = defineCommand<Record<string, never>, { readonly sent: number }>('hr.send-employee-document-reminders.v1')
const Job = defineJob<void>('hr.employee-document-reminders')
const UPDATE = { permission: 'hr.employee-document.update' } as const
const RESOURCE = 'hr.employee-document'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<EmployeeDocumentRow>
  readonly to: (row: EmployeeDocumentRow) => ReadonlyArray<string | null>
}
export const employeeDocumentReminderRules: readonly Rule[] = translated([
  {
    id: 'expiring',
    title: 'Personel belgesinin süresi 30 gün sonra doluyor',
    days: 30,
    on: (date) => ({ valid_until: date }),
    to: (r) => [r.responsible_user_id],
  },
  {
    id: 'expired',
    title: 'Personel belgesinin süresi doldu',
    days: -1,
    on: (date) => ({ valid_until: date }),
    to: (r) => [r.responsible_user_id],
  },
])

export function employeeDocumentReminderCommandHandlers(table: ScopedTable<EmployeeDocumentRow>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendEmployeeDocumentReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of employeeDocumentReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: [row.number, row.document_no].filter(Boolean).join(' · '),
            link: `/hr/employee-documents/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const employeeDocumentReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendEmployeeDocumentReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'hr.employee-document-reminders', job: Job, cron }),
}
