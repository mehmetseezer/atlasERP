/**
 * Zimmetler: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_HR_ASSET_ISSUE_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { AssetIssueRow } from './asset-issue.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendAssetIssueReminders = defineCommand<Record<string, never>, { readonly sent: number }>('hr.send-asset-issue-reminders.v1')
const Job = defineJob<void>('hr.asset-issue-reminders')
const UPDATE = { permission: 'hr.asset-issue.update' } as const
const RESOURCE = 'hr.asset-issue'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<AssetIssueRow>
  readonly to: (row: AssetIssueRow) => ReadonlyArray<string | null>
  /** Boşsa bütün durumlar */
  readonly states: readonly string[]
}
export const assetIssueReminderRules: readonly Rule[] = translated([
  {
    id: 'due',
    title: 'Zimmetin iade günü geldi',
    days: 0,
    on: (date) => ({ due_on: date }),
    to: (r) => [r.issued_by_user_id],
    states: ['issued'],
  },
])

export function assetIssueReminderCommandHandlers(table: ScopedTable<AssetIssueRow>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendAssetIssueReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of assetIssueReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {
          if (rule.states.length && !rule.states.includes(row.status)) continue
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: [row.number, row.item].filter(Boolean).join(' · '),
            link: `/hr/asset-issues/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const assetIssueReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendAssetIssueReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'hr.asset-issue-reminders', job: Job, cron }),
}
