/**
 * İK'nın sabah hatırlatmaları (ADR-0083), her gün 08.00 (ATLAS_HR_REMINDERS_CRON ile değişir). Ayarlardaki sorumluya:
 * yarın, bugün ve dün dolan SGK bildirimi, 30 gün sonra biten belirli süreli sözleşme ve bugün işten ayrılan. Onaylayana:
 * iki gündür bekleyen izin talebi.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import type { SgkFilingKindDto } from '../contracts/index.ts'
import { addDays } from '../domain/leave.ts'
import { CONTRACT_DAYS } from './agenda.ts'
import type { StaffTables } from './rows.ts'
import { loadSettings } from './settings.ts'
import { sgkFilings } from './sgk-filings.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendHrReminders = defineCommand<Record<string, never>, { readonly sent: number }>('hr.send-reminders.v1')
const Job = defineJob<void>('hr.reminders')
const WAIT_DAYS = 2
const day = (iso: string) => iso.split('-').reverse().join('.')
const KIND: Record<SgkFilingKindDto, string> = {
  entry: sourceText('SGK işe giriş bildirgesi'),
  exit: sourceText('SGK işten ayrılış bildirgesi'),
  absence: sourceText('SGK çalışılmadığına dair bildirim'),
}

export function hrReminderHandler(t: StaffTables): CommandHandlerRegistration<Record<string, never>, { sent: number }> {
  return {
    command: SendHrReminders,
    access: { permission: 'hr.settings.manage' },
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const today = localDate(ctx.now())
      const people = new Map((await t.employees.find({})).map((e) => [e.id, e.name]))
      let sent = 0
      const to = (await loadSettings(t.settings)).responsibleUserId
      if (to) {
        const say = async (kind: string, title: string, body: string, link: string) => {
          sent += await ctx.notifications.notify([to], { kind, title, body, link })
        }
        const edge = [addDays(today, 1), today, addDays(today, -1)]
        for (const f of (await sgkFilings(t, today)) ?? [])
          if ((f.state === 'due' || f.state === 'late') && edge.includes(f.dueDate))
            await say(
              f.state === 'late' ? 'hr.sgk-late' : 'hr.sgk-due',
              f.state === 'late' ? sourceText('{name} süresinde kaydedilmedi', { name: KIND[f.kind] }) : f.dueDate === today ? sourceText('Son gün bugün: {name}', { name: KIND[f.kind] }) : sourceText('Son gün yarın: {name}', { name: KIND[f.kind] }),
              `${f.employeeName} · ${day(f.dueDate)}`,
              '/hr/sgk-filings'
            )
        for (const j of await t.employments.find({ status: 'active' })) {
          const name = people.get(j.employee_id) ?? ''
          if (j.end_date === today) await say('hr.employment-last-day', sourceText('Bugün son çalışma günü: {name}', { name }), sourceText('Zimmet iadesini ve çıkış kaydını tamamlayın.'), `/hr/employments/${j.id}`)
          else if (!j.end_date && j.contract_type === 'fixed' && j.contract_end === addDays(today, CONTRACT_DAYS)) await say('hr.employment-contract-end', sourceText('Belirli süreli sözleşme 30 gün sonra bitiyor: {name}', { name }), day(j.contract_end), `/hr/employments/${j.id}`)
        }
      }
      for (const r of await t.leaveRequests.find({ status: 'submitted' }))
        if (r.approver_user_id && localDate(new Date(r.updated_at)) === addDays(today, -WAIT_DAYS))
          sent += await ctx.notifications.notify([r.approver_user_id], {
            kind: 'hr.leave-request-waiting',
            title: sourceText('İzin talebi iki gündür onayınızı bekliyor'),
            body: `${people.get(r.employee_id) ?? r.number} · ${day(r.start_date)} - ${day(r.end_date)}`,
            link: `/hr/leave-requests/${r.id}`,
            resource: { type: 'hr.leave-request', id: r.id },
          })
      return { sent }
    },
  }
}

export const hrReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendHrReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'hr.reminders', job: Job, cron }),
}
