/**
 * Muhasebenin sabah hatırlatmaları (ADR-0082). Her gün 08.00'de (ATLAS_ACCOUNTING_REMINDERS_CRON ile değişir) ayarlardaki
 * sorumluya gider: son günü yaklaşan ve dün geçen beyanname, son bir günde fişi oluşmayan olay. Her konu bir kez bildirilir.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, defineJob, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import type { TaxFilingDto } from '../contracts/index.ts'
import { storedPeriodName } from '../domain/periods.ts'
import { TAX_FILING_RESOURCE, today, type AccountingDeps } from './deps.ts'
import { loadSettings } from './settings.ts'
import { pendingFilings } from './tax-calendar.ts'

/** Yalnızca sistem kimliği çalıştırır. */
export const SendAccountingReminders = defineCommand<Record<string, never>, { readonly sent: number }>('accounting.send-reminders.v1')
const Job = defineJob<void>('accounting.reminders')
const DAY_MS = 86_400_000
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

const KIND: Record<TaxFilingDto['kind'], string> = {
  vat1: sourceText('KDV beyannamesi'),
  vat2: sourceText('2 No.lu KDV beyannamesi'),
  withholding: sourceText('Muhtasar ve prim hizmet beyannamesi'),
  provisional: sourceText('Geçici vergi beyannamesi'),
  annual: sourceText('Yıllık vergi beyannamesi'),
  e_ledger: sourceText('e-Defter beratı'),
}
const storedPeriod = (f: TaxFilingDto) => (/^\d{4}-\d{2}$/.test(f.period) ? storedPeriodName(f.from) : f.period.includes('Q') ? sourceText('{year} {no}. dönem', { year: f.period.slice(0, 4), no: f.period.slice(-1) }) : f.period)
const day = (iso: string) => iso.split('-').reverse().join('.')

export function reminderHandlers(deps: AccountingDeps) {
  const send: CommandHandlerRegistration<Record<string, never>, { sent: number }> = {
    command: SendAccountingReminders,
    access: { permission: 'accounting.vat.manage' },
    async handle(_input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca zamanlanmış işe açıktır.'))
      const settings = await loadSettings(deps)
      const to = settings.responsibleUserId
      if (!to) return { sent: 0 }
      const now = today(ctx)
      let sent = 0
      if (settings.taxTrackingStart)
        for (const f of await pendingFilings(deps, ctx, addDays(now, 45))) {
          const late = f.dueDate === addDays(now, -1)
          const near = settings.taxNoticeDays > 0 && f.dueDate === addDays(now, settings.taxNoticeDays)
          if (!late && !near) continue
          const name = KIND[f.kind]
          sent += await ctx.notifications.notify([to], {
            kind: late ? 'accounting.tax-late' : 'accounting.tax-due',
            title: late ? sourceText('{name} verildi olarak kaydedilmedi', { name }) : sourceText('{days} gün sonra son gün: {name}', { days: settings.taxNoticeDays, name }),
            body: `${storedPeriod(f)} · ${sourceText('son gün {date}', { date: day(f.dueDate) })}`,
            link: `/accounting/tax-calendar/${f.id}`,
            resource: { type: TAX_FILING_RESOURCE, id: f.id },
          })
        }
      const since = new Date(ctx.now().getTime() - DAY_MS).toISOString()
      const failed = await deps.t.postingLog.select({ where: { status: 'failed', created_at: { from: since } } })
      if (failed.length)
        sent += await ctx.notifications.notify([to], {
          kind: 'accounting.posting-failed',
          title: sourceText('{count} işlemin muhasebe fişi oluşmadı', { count: failed.length }),
          body: failed.slice(0, 5).map((e) => e.source_no).join(', '),
          link: '/accounting/posting-events',
        })
      return { sent }
    },
  }
  return [send]
}

export const accountingReminders: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(SendAccountingReminders, {})
    },
  },
  schedule: (cron) => ({ name: 'accounting.reminders', job: Job, cron }),
}
