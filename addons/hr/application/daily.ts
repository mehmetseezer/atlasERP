/**
 * Günlük iş (her sabah 06.00, ATLAS_HR_DAILY_CRON ile değişir): yıl dönümü gelen izin hak edişlerini yazar ve
 * deneme süresi yedi gün sonra bitecek personelin yöneticisine haber verir. "Hak edişleri hesapla" düğmesi de aynı
 * komutu çalıştırır; hatırlatma yalnızca zamanlanmış işte gider.
 */
import { sourceText } from '@atlas/kernel'
import { defineJob, localDate, type CommandHandlerRegistration, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { RunDaily, type DailyRunDto } from '../contracts/index.ts'
import { addDays } from '../domain/leave.ts'
import { accrue } from './leave.ts'
import { managerOf } from './people.ts'
import type { LeaveTables } from './rows.ts'

const Job = defineJob<void>('hr.daily')
const PROBATION_NOTICE_DAYS = 7

export function dailyCommandHandler(t: LeaveTables): CommandHandlerRegistration<Record<string, never>, DailyRunDto> {
  return {
    command: RunDaily,
    access: { permission: 'hr.leave-entitlement.create' },
    async handle(_input, ctx) {
      const today = localDate(ctx.now())
      let [accrued, reminded] = [0, 0]
      for (const employment of await t.employments.find({ status: 'active' })) {
        const employee = await t.employees.findOne({ id: employment.employee_id })
        if (!employee) continue
        accrued += await accrue(t, ctx, employee, employment, today)
        if (ctx.principal?.kind !== 'system' || employment.probation_end !== addDays(today, PROBATION_NOTICE_DAYS)) continue
        const manager = await managerOf(t, employee)
        if (manager?.user_id)
          reminded += await ctx.notifications.notify([manager.user_id], {
            kind: 'hr.employment-probation',
            title: sourceText('Deneme süresi bir hafta sonra bitiyor'),
            body: `${employee.name} · ${employment.probation_end.split('-').reverse().join('.')}`,
            link: `/hr/employees/${employee.id}`,
            resource: { type: 'hr.employee', id: employee.id },
          })
      }
      return { accrued, reminded }
    },
  }
}

export const daily: { readonly job: JobRegistration<void>; readonly schedule: (cron: string) => ScheduleRegistration } = {
  job: {
    job: Job,
    maxAttempts: 3,
    handle: async (_payload, ctx) => {
      await ctx.commands.dispatch(RunDaily, {})
    },
  },
  schedule: (cron) => ({ name: 'hr.daily', job: Job, cron }),
}
