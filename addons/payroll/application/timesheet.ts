/**
 * Puantajlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateTimesheet,
  DeleteTimesheet,
  GetTimesheet,
  ListTimesheets,
  PageTimesheets,
  UpdateTimesheet,
  type TimesheetSource,
  type TimesheetMissingDayCode,
  type TimesheetDto,
  type TimesheetInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type TimesheetRow = {
  id: string
  company_id: string
  period_id: string
  employee_id: string
  source: string | null
  sgk_days: number | null
  employed_days: number
  worked_days: number | null
  weekend_days: number | null
  holiday_days: number | null
  paid_leave_days: number | null
  unpaid_leave_days: number | null
  sick_days: number | null
  missing_day_code: string | null
  overtime_hours: string | null
  excess_hours: string | null
  holiday_work_days: string | null
  note: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.timesheet.read' } as const
const CREATE = { permission: 'payroll.timesheet.create' } as const
const UPDATE = { permission: 'payroll.timesheet.update' } as const
const DELETE = { permission: 'payroll.timesheet.delete' } as const
const RESOURCE = 'payroll.timesheet'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toTimesheet(r: TimesheetRow): TimesheetDto {
  return {
    id: r.id,
    periodId: r.period_id,
    employeeId: r.employee_id,
    source: r.source as TimesheetSource | null,
    sgkDays: r.sgk_days,
    employedDays: r.employed_days,
    workedDays: r.worked_days,
    weekendDays: r.weekend_days,
    holidayDays: r.holiday_days,
    paidLeaveDays: r.paid_leave_days,
    unpaidLeaveDays: r.unpaid_leave_days,
    sickDays: r.sick_days,
    missingDayCode: r.missing_day_code as TimesheetMissingDayCode | null,
    overtimeHours: r.overtime_hours,
    excessHours: r.excess_hours,
    holidayWorkDays: r.holiday_work_days,
    note: r.note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTimesheetInput(r: InputReader): TimesheetInput {
  const periodId = r.text('periodId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const employedDays = r.int('employedDays', { required: true, min: 0, max: 31 })
  const workedDays = r.int('workedDays', { min: 0, max: 31 })
  const weekendDays = r.int('weekendDays', { min: 0, max: 31 })
  const holidayDays = r.int('holidayDays', { min: 0, max: 31 })
  const paidLeaveDays = r.int('paidLeaveDays', { min: 0, max: 31 })
  const unpaidLeaveDays = r.int('unpaidLeaveDays', { min: 0, max: 31 })
  const sickDays = r.int('sickDays', { min: 0, max: 31 })
  const missingDayCode = r.text('missingDayCode', { pattern: /^(01|03|04|05|06|07|08|09|10|11|12|13|15|16|17|18|19|20|21|22|23|24|25|26|27)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const overtimeHours = r.text('overtimeHours', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('overtimeHours', overtimeHours, { min: '0' })
  const excessHours = r.text('excessHours', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('excessHours', excessHours, { min: '0' })
  const holidayWorkDays = r.text('holidayWorkDays', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('holidayWorkDays', holidayWorkDays, { min: '0' })
  const note = r.text('note', { max: 200 }) ?? ''
  return {
    periodId: periodId as string,
    employeeId: employeeId as string,
    employedDays: employedDays as number,
    ...(workedDays !== undefined ? { workedDays } : {}),
    ...(weekendDays !== undefined ? { weekendDays } : {}),
    ...(holidayDays !== undefined ? { holidayDays } : {}),
    ...(paidLeaveDays !== undefined ? { paidLeaveDays } : {}),
    ...(unpaidLeaveDays !== undefined ? { unpaidLeaveDays } : {}),
    ...(sickDays !== undefined ? { sickDays } : {}),
    ...(missingDayCode !== undefined ? { missingDayCode: missingDayCode as TimesheetMissingDayCode } : {}),
    ...(overtimeHours !== undefined ? { overtimeHours } : {}),
    ...(excessHours !== undefined ? { excessHours } : {}),
    ...(holidayWorkDays !== undefined ? { holidayWorkDays } : {}),
    note,
  }
}

const columnsOf = (input: TimesheetInput) => ({
    period_id: input.periodId,
    employee_id: input.employeeId,
    employed_days: input.employedDays,
    worked_days: input.workedDays ?? null,
    weekend_days: input.weekendDays ?? null,
    holiday_days: input.holidayDays ?? null,
    paid_leave_days: input.paidLeaveDays ?? null,
    unpaid_leave_days: input.unpaidLeaveDays ?? null,
    sick_days: input.sickDays ?? null,
    missing_day_code: input.missingDayCode ?? null,
    overtime_hours: input.overtimeHours ?? null,
    excess_hours: input.excessHours ?? null,
    holiday_work_days: input.holidayWorkDays ?? null,
    note: input.note ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/timesheet-refs.ts). */
export interface TimesheetRefs {
  periodId(id: string): Promise<unknown>
  employeeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TimesheetRefs, input: TimesheetInput, before?: TimesheetRow) {
  const links = [
    { path: 'periodId', value: input.periodId, old: before?.period_id, find: refs.periodId },
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Geçmişte görünen alan farkı */
export const timesheetChanges = (before: TimesheetRow, after: TimesheetRow) =>
  auditDiff({ ...toTimesheet(before) }, { ...toTimesheet(after) }, ['periodId', 'employeeId', 'source', 'sgkDays', 'employedDays', 'workedDays', 'weekendDays', 'holidayDays', 'paidLeaveDays', 'unpaidLeaveDays', 'sickDays', 'missingDayCode', 'overtimeHours', 'excessHours', 'holidayWorkDays', 'note'])

export function timesheetQueryHandlers(table: ScopedTable<TimesheetRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TimesheetDto[]> = {
    query: ListTimesheets,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['note', 'asc']] })).map(toTimesheet)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TimesheetDto>> = {
    query: PageTimesheets,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['note', 'asc']] },
        grid,
        { periodId: 'period_id', employeeId: 'employee_id' }
      )
      return { ...found, rows: found.rows.map(toTimesheet) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TimesheetDto> = {
    query: GetTimesheet,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Puantaj bulunamadı.'))
      return toTimesheet(row)
    },
  }
  return [list, page, get]
}

export function timesheetCommandHandlers(table: ScopedTable<TimesheetRow>, refs: TimesheetRefs, rules: RecordRules<TimesheetInput, TimesheetRow>) {
  const create: CommandHandlerRegistration<TimesheetInput, TimesheetDto> = {
    command: CreateTimesheet,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readTimesheetInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: TimesheetRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        source: null,
        sgk_days: null,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toTimesheet(row)
    },
  }

  const update: CommandHandlerRegistration<TimesheetInput & { id: string; version: number }, TimesheetDto> = {
    command: UpdateTimesheet,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTimesheetInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Puantaj bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: TimesheetRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, timesheetChanges(before, after))
      return toTimesheet(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTimesheet,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Puantaj bulunamadı.'))
      await rules.remove?.(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
