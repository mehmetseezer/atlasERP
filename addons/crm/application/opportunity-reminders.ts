/**
 * Fırsatlar: günlük hatırlatmalar (üreten: atlas make:entity). İş her sabah 08.00'de çalışır
 * (ATLAS_CRM_OPPORTUNITY_REMINDERS_CRON ile değişir) ve tarihi gelen kayıtların kişilerine bildirim gönderir.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration, type ScopedTable } from '@atlas/sdk'
import type { OpportunityRow } from './opportunity.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendOpportunityReminders = defineCommand<Record<string, never>, { readonly sent: number }>('crm.send-opportunity-reminders.v1')
const Job = defineJob<void>('crm.opportunity-reminders')
const UPDATE = { permission: 'crm.opportunity.update' } as const
const RESOURCE = 'crm.opportunity'
const DAY = 86_400_000

interface Rule {
  readonly id: string
  readonly title: string
  /** Tarihten kaç gün önce; eksi değer tarihten sonra */
  readonly days: number
  readonly on: (date: string) => Partial<OpportunityRow>
  readonly to: (row: OpportunityRow) => ReadonlyArray<string | null>
  /** Boşsa bütün durumlar */
  readonly states: readonly string[]
}
export const opportunityReminderRules: readonly Rule[] = translated([
  {
    id: 'overdue',
    title: 'Fırsatın kapanış tarihi geçti',
    days: -1,
    on: (date) => ({ expected_close: date }),
    to: (r) => [r.owner_id],
    states: ['open', 'quoted'],
  },
])

export function opportunityReminderCommandHandlers(table: ScopedTable<OpportunityRow>) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendOpportunityReminders,
    access: UPDATE,
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = Date.parse(localDate(ctx.now()))
      let sent = 0
      for (const rule of opportunityReminderRules) {
        const date = new Date(today + rule.days * DAY).toISOString().slice(0, 10)
        for (const row of await table.find(rule.on(date))) {
          if (rule.states.length && !rule.states.includes(row.status)) continue
          const users = [...new Set(rule.to(row).filter((id): id is string => !!id))]
          if (!users.length) continue
          sent += await ctx.notifications.notify(users, {
            kind: `${RESOURCE}-${rule.id}`,
            title: rule.title,
            body: [row.number, row.name].filter(Boolean).join(' · '),
            link: `/crm/opportunities/${row.id}`,
            resource: { type: RESOURCE, id: row.id },
          })
        }
      }
      return { sent }
    },
  }
  return [send]
}

export const opportunityReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendOpportunityReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'crm.opportunity-reminders', job: Job, cron }),
}
