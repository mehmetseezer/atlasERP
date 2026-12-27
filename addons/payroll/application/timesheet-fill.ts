/** Puantajın hr kayıtlarından doldurulması (iş kuralı 7): dönem açılınca, düğmeyle ve hr olaylarında. */
import { AuthorizationError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { defineCommand, ID, InputReader, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { FillTimesheets, type FillResultDto, type PayrollSettingsDto, type PeriodStatus } from '../contracts/index.ts'
import { fillDays, monthEnd, monthStart, paidDays, type CalendarDay } from '../domain/calendar.ts'
import type { Ctx, PayrollDeps, Person } from './deps.ts'
import type { PeriodRow } from './period.ts'
import { loadSettings } from './settings.ts'
import type { TimesheetRow } from './timesheet.ts'

const PERIOD = 'payroll.period'

/** hr bu izinler olmadan yalnızca kullanıcının ekibini gösterir; eksik personelle bordro hesaplanmaz. */
export async function requireAllPeople(ctx: Ctx): Promise<void> {
  if (ctx.principal?.kind === 'system') return
  for (const permission of ['hr.employee.read-all', 'hr.employment.read', 'hr.leave-request.read-all'])
    if (!(await ctx.can(permission)))
      throw new AuthorizationError(__('Bordro bütün personelle hesaplanır; rolünüzde "{permission}" izni de olmalı.', { permission }))
}

export const monthPeople = (deps: PayrollDeps, month: string): Promise<Person[]> => deps.s.people(monthStart(month), monthEnd(month))

interface FillContext {
  readonly period: Pick<PeriodRow, 'id' | 'month'>
  readonly calendar: readonly CalendarDay[]
  readonly settings: PayrollSettingsDto
}

type DayColumns = Pick<TimesheetRow, 'source' | 'sgk_days' | 'employed_days' | 'worked_days' | 'weekend_days' | 'holiday_days' | 'paid_leave_days' | 'unpaid_leave_days' | 'sick_days' | 'missing_day_code' | 'note'>

async function daysOf(deps: PayrollDeps, x: FillContext, person: Person): Promise<DayColumns> {
  const leaves = await deps.s.leaves(person.employeeId, monthStart(x.period.month), monthEnd(x.period.month))
  const d = fillDays(x.period.month, person.employments, x.calendar, leaves, x.settings.paySickDays)
  return {
    source: 'auto',
    sgk_days: paidDays(x.period.month, d, x.settings.dayBasis),
    employed_days: d.employedDays,
    worked_days: d.workedDays,
    weekend_days: d.weekendDays,
    holiday_days: d.holidayDays,
    paid_leave_days: d.paidLeaveDays,
    unpaid_leave_days: d.unpaidLeaveDays,
    sick_days: d.sickDays,
    missing_day_code: d.missingDayCode,
    note: d.note,
  }
}

/** Eksik satırları ekler, otomatik satırları yeniler. Mesai saatleri ve elle düzeltilen satırlar korunur. */
export async function fillPeriod(deps: PayrollDeps, ctx: HandlerContext, period: Pick<PeriodRow, 'id' | 'month'>, employeeId?: string): Promise<FillResultDto> {
  const x: FillContext = {
    period,
    calendar: await deps.s.calendar(monthStart(period.month), monthEnd(period.month)),
    settings: await loadSettings(deps.t.settings),
  }
  const people = (await monthPeople(deps, period.month)).filter((p) => !employeeId || p.employeeId === employeeId)
  const existing = new Map((await deps.t.timesheets.find({ period_id: period.id })).map((r) => [r.employee_id, r]))
  const now = ctx.now().toISOString()
  let [filled, kept] = [0, 0]
  for (const person of people) {
    const row = existing.get(person.employeeId)
    existing.delete(person.employeeId)
    if (row?.source === 'manual') {
      kept++
      continue
    }
    const days = await daysOf(deps, x, person)
    if (row) await deps.t.timesheets.updateVersioned({ id: row.id }, row.version, { ...days, updated_at: now })
    else
      await deps.t.timesheets.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        period_id: period.id,
        employee_id: person.employeeId,
        overtime_hours: null,
        excess_hours: null,
        holiday_work_days: null,
        ...days,
        version: 1,
        created_at: now,
        updated_at: now,
      })
    filled++
  }
  // Bu ay artık çalışmayan personelin otomatik satırı kalkar.
  for (const row of existing.values())
    if (row.source === 'auto' && (!employeeId || row.employee_id === employeeId)) await deps.t.timesheets.delete({ id: row.id })
  return { filled, kept }
}

export interface PeopleChange {
  readonly employeeId: string
  readonly reason: string
}
/** hr olayları: açık dönemde personelin puantajı yenilenir, hesaplanmış dönemde uyarı notu bırakılır. */
export const ApplyPeopleChange = defineCommand<PeopleChange, void>('payroll.apply-people-change.v1')

const FROZEN: readonly PeriodStatus[] = ['calculated', 'pending_approval', 'approved']

export function timesheetFillHandlers(deps: PayrollDeps) {
  const fill: CommandHandlerRegistration<{ periodId: string }, FillResultDto> = {
    command: FillTimesheets,
    access: { permission: 'payroll.timesheet.update' },
    validate(input) {
      const r = new InputReader(input)
      const periodId = r.text('periodId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { periodId }
    },
    async handle({ periodId }, ctx) {
      await requireAllPeople(ctx)
      const period = await deps.t.periods.lockForUpdate({ id: periodId })
      if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
      if (period.status !== 'open') throw new ValidationError(__('Puantaj yalnızca açık dönemde doldurulur.'))
      const result = await fillPeriod(deps, ctx, period)
      ctx.audit.resource(PERIOD, period.id)
      return result
    },
  }
  const change: CommandHandlerRegistration<PeopleChange, void> = {
    command: ApplyPeopleChange,
    access: { permission: 'payroll.timesheet.update' },
    async handle(input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca olay tüketicilerine açıktır.'))
      for (const period of await deps.t.periods.find()) {
        if (period.status === 'open') await fillPeriod(deps, ctx, period, input.employeeId)
        else if ((FROZEN as readonly string[]).includes(period.status)) {
          const person = (await monthPeople(deps, period.month)).find((p) => p.employeeId === input.employeeId)
          if (person) await ctx.activity.note(PERIOD, period.id, sourceText('{name}: {reason}. Bu dönemi etkiliyorsa girişlere geri dönüp yeniden hesaplayın.', { name: person.name, reason: input.reason }))
        }
      }
    },
  }
  return [fill, change]
}
