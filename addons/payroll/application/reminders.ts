/**
 * Bordronun sabah hatırlatmaları (ADR-0085), her gün 08.00 (ATLAS_PAYROLL_REMINDERS_CRON ile değişir). Ayarlardaki
 * sorumluya: ay bitmeden üç gün önce girişler, ödeme gününe iki gün kala ve o gün kesinleşmemiş bordro, süresi dolan parametre.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { monthEnd } from '../domain/calendar.ts'
import { daysBefore } from '../domain/monthly-work.ts'
import type { PayrollDeps } from './deps.ts'
import { ParameterNameOptions } from '../contracts/index.ts'
import { draftPeriod } from './payroll-run.ts'
import { loadSettings } from './settings.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendPayrollReminders = defineCommand<Record<string, never>, { readonly sent: number }>('payroll.send-reminders.v1')
const Job = defineJob<void>('payroll.reminders')
const ENTRY_DAYS = 3
const PAY_DAYS = 2
const PARAMETER_DAYS = 7
/** Saklanan metin kullanıcının biçiminde değil, Türkiye biçiminde yazılır. */
const day = (iso: string) => iso.split('-').reverse().join('.')

export function payrollReminderHandler(deps: PayrollDeps): CommandHandlerRegistration<Record<string, never>, { sent: number }> {
  const { t } = deps
  return {
    command: SendPayrollReminders,
    access: { permission: 'payroll.settings.manage' },
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const to = (await loadSettings(t.settings)).responsibleUserId
      if (!to) return { sent: 0 }
      const today = localDate(ctx.now())
      let sent = 0
      const say = async (kind: string, title: string, body: string, link: string) => {
        sent += await ctx.notifications.notify([to], { kind, title, body, link })
      }
      const month = today.slice(0, 7)
      if (today === daysBefore(monthEnd(month), ENTRY_DAYS)) {
        const period = await t.periods.findOne({ month })
        const title = sourceText('{month} bordrosunun girişlerini tamamlayın', { month: day(month) })
        if (!period) await say('payroll.period-missing', title, sourceText('Bu ayın bordro dönemi henüz açılmadı.'), `/payroll/periods/new?month=${month}`)
        else if (period.status === 'open') {
          const { blockers } = (await draftPeriod(deps, period)).check
          await say('payroll.entries-due', title, blockers.length ? sourceText('Hesaplamayı durduran {count} konu var.', { count: blockers.length }) : sourceText('Mesai, eksik gün, prim ve kesintileri girin.'), `/payroll/periods/${period.id}/entries`)
        }
      }
      for (const p of await t.periods.select({ where: { status: { not: 'posted' } }, orderBy: [['month', 'asc']] })) {
        const payday = p.payment_date ?? monthEnd(p.month)
        if (today === payday) await say('payroll.payday', sourceText('Ödeme günü bugün: {month} bordrosu kesinleşmedi', { month: day(p.month) }), '', `/payroll/periods/${p.id}`)
        else if (today === daysBefore(payday, PAY_DAYS)) await say('payroll.payday', sourceText('{month} bordrosunun ödemesine iki gün kaldı', { month: day(p.month) }), sourceText('Ödeme günü {date}; bordro henüz kesinleşmedi.', { date: day(payday) }), `/payroll/periods/${p.id}`)
      }
      const versions = await t.parameters.find()
      const ending = versions.filter((v) => v.valid_to === daysBefore(today, -PARAMETER_DAYS) && !versions.some((n) => n.name === v.name && n.valid_from > v.valid_from))
      if (ending.length)
        await say('payroll.parameter-expiring', sourceText('Yasal parametrenin süresi yedi gün sonra doluyor'), ending.map((v) => ParameterNameOptions.find((o) => o.value === v.name)?.label ?? v.name).join(', '), '/payroll/parameters')
      return { sent }
    },
  }
}

export const payrollReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendPayrollReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'payroll.reminders', job: Job, cron }),
}
