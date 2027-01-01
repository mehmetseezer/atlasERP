/**
 * Belgeler: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_LOGISTICS_DOCUMENT_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { DocumentRow } from './document.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendDocumentReminders = defineCommand<Record<string, never>, { readonly sent: number }>('logistics.send-document-reminders.v1')
const Job = defineJob<void>('logistics.document-reminders')
const UPDATE = { permission: 'logistics.document.update' } as const
const RESOURCE = 'logistics.document'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<DocumentRow>
  readonly to: (row: DocumentRow) => ReadonlyArray<string | null>
  /** Boşsa bütün durumlar */
  readonly states: readonly string[]
}
export const documentReminderRules: readonly Rule[] = translated([
  {
    id: 'd30',
    title: 'Belgenin bitmesine 30 gün kaldı',
    days: 30,
    on: (date) => ({ valid_to: date }),
    to: (r) => [r.responsible_id],
    states: ['current'],
  },
  {
    id: 'd15',
    title: 'Belgenin bitmesine 15 gün kaldı',
    days: 15,
    on: (date) => ({ valid_to: date }),
    to: (r) => [r.responsible_id],
    states: ['current'],
  },
  {
    id: 'd3',
    title: 'Belgenin bitmesine 3 gün kaldı',
    days: 3,
    on: (date) => ({ valid_to: date }),
    to: (r) => [r.responsible_id],
    states: ['current'],
  },
  {
    id: 'd-1',
    title: 'Belgenin süresi doldu',
    days: -1,
    on: (date) => ({ valid_to: date }),
    to: (r) => [r.responsible_id],
    states: ['current'],
  },
  {
    id: 'd-7',
    title: 'Belge bir haftadır geçersiz',
    days: -7,
    on: (date) => ({ valid_to: date }),
    to: (r) => [r.responsible_id],
    states: ['current'],
  },
])

export function documentReminderCommandHandlers(table: ScopedTable<DocumentRow>, describe: (row: DocumentRow) => Promise<string>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendDocumentReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of documentReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {
          if (rule.states.length && !rule.states.includes(row.status)) continue
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: await describe(row),
            link: `/logistics/documents/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const documentReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendDocumentReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'logistics.document-reminders', job: Job, cron }),
}
