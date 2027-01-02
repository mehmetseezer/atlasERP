/**
 * Takip hatırlatmaları (ADR-0084), her sabah 08.00 (ATLAS_CRM_FOLLOW_UP_REMINDERS_CRON ile değişir). Kaydın sahibine: sessiz kalma
 * süresi dolan aday ve fırsat, süresinde aranmamış yeni aday. Her kayıt için bir kez, sınırın aşıldığı gün. Teklifin takip gününü sales hatırlatır.
 */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import type { FollowUpDto } from '../contracts/index.ts'
import { collectFollowUps, type FollowUpSources, type FollowUpTables } from './follow-ups.ts'
import { loadSettings } from './settings.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendFollowUpReminders = defineCommand<Record<string, never>, { readonly sent: number }>('crm.send-follow-up-reminders.v1')
const Job = defineJob<void>('crm.follow-up-reminders')
const lateLead = (f: FollowUpDto) => f.reason === 'lateLead'
const TITLES: Readonly<Partial<Record<FollowUpDto['reason'], string>>> = translated({
  silent: 'Uzun süredir görüşülmedi',
  lateLead: 'Yeni aday hâlâ aranmadı',
})

export function followUpReminderHandler(t: FollowUpTables, sources: FollowUpSources): CommandHandlerRegistration<Record<string, never>, { sent: number }> {
  return {
    command: SendFollowUpReminders,
    access: { permission: 'crm.lead.update' },
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const { silentDays, leadResponseDays } = await loadSettings(t.settings)
      const edge: Readonly<Partial<Record<FollowUpDto['reason'], number>>> = { silent: silentDays, lateLead: leadResponseDays + 1 }
      const every = () => true
      let sent = 0
      for (const f of await collectFollowUps(t, sources, { leads: every, opportunities: every, activities: null }, localDate(ctx.now()))) {
        if (!f.ownerId || edge[f.reason] !== f.days) continue
        const lead = f.type === 'lead'
        sent += await ctx.notifications.notify([f.ownerId], {
          kind: lateLead(f) ? 'crm.lead-uncalled' : 'crm.follow-up-silent',
          title: TITLES[f.reason]!,
          body: [f.number, f.title, f.company].filter(Boolean).join(' · '),
          link: lead ? `/crm/leads/${f.id}` : `/crm/opportunities/${f.id}`,
          resource: { type: lead ? 'crm.lead' : 'crm.opportunity', id: f.id },
        })
      }
      return { sent }
    },
  }
}

export const followUpReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendFollowUpReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'crm.follow-up-reminders', job: Job, cron }),
}
