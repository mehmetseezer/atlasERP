/** Bordro · Puantajlar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTimesheet,
  DeleteTimesheet,
  GetTimesheet,
  PageTimesheets,
  UpdateTimesheet,
  TimesheetSourceOptions,
  TimesheetMissingDayCodeOptions,
  ListPeriods,
  ListTimesheetLinkChoices,
  type TimesheetDto,
  type TimesheetInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'timesheets'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.timesheet.create'), ctx.can('payroll.timesheet.update'), ctx.can('payroll.timesheet.delete')])
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

const periodOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListPeriods, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const hrEmployeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTimesheetLinkChoices, { source: 'hrEmployee' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], periodChoices, hrEmployeeChoices] = await Promise.all([
    can(ctx),
    periodOptions(ctx),
    hrEmployeeOptions(ctx),
  ])
  const fields = [
    { value: 'periodId', label: __('Dönem'), options: periodChoices },
    { value: 'employeeId', label: __('Personel'), options: hrEmployeeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTimesheets, { grid })
  return respond.view('payroll::timesheets/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(periodChoices, d.periodId), optionLabel(hrEmployeeChoices, d.employeeId), optionLabel(TimesheetSourceOptions, d.source), d.sgkDays === null ? '' : String(d.sgkDays), d.employedDays === null ? '' : String(d.employedDays), d.workedDays === null ? '' : String(d.workedDays)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  periodId: string
  employeeId: string
  employedDays: string
  workedDays: string
  weekendDays: string
  holidayDays: string
  paidLeaveDays: string
  unpaidLeaveDays: string
  sickDays: string
  missingDayCode: string
  overtimeHours: string
  excessHours: string
  holidayWorkDays: string
  note: string
}

async function form(
  ctx: HttpRequestContext,
  record: TimesheetDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [periodChoices, hrEmployeeChoices] = await Promise.all([periodOptions(ctx), hrEmployeeOptions(ctx)])
  return respond.view(
    'payroll::timesheets/form',
    {
      record: record ?? null,
      title: record ? record.note : __('Yeni puantaj'),
      number: record ? record.note : '',
      values,
      options: {
        periodId: withCurrent(periodChoices, values.periodId),
        employeeId: withCurrent(hrEmployeeChoices, values.employeeId),
        missingDayCode: TimesheetMissingDayCodeOptions,
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { source: optionLabel(TimesheetSourceOptions, record.source), sgkDays: record.sgkDays === null ? '' : String(record.sgkDays) } : {},
      deletable: !!record && canDelete,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: TimesheetDto): Values => ({
  periodId: d.periodId ?? '',
  employeeId: d.employeeId ?? '',
  employedDays: d.employedDays === null ? '' : String(d.employedDays),
  workedDays: d.workedDays === null ? '' : String(d.workedDays),
  weekendDays: d.weekendDays === null ? '' : String(d.weekendDays),
  holidayDays: d.holidayDays === null ? '' : String(d.holidayDays),
  paidLeaveDays: d.paidLeaveDays === null ? '' : String(d.paidLeaveDays),
  unpaidLeaveDays: d.unpaidLeaveDays === null ? '' : String(d.unpaidLeaveDays),
  sickDays: d.sickDays === null ? '' : String(d.sickDays),
  missingDayCode: d.missingDayCode ?? '',
  overtimeHours: d.overtimeHours ?? '',
  excessHours: d.excessHours ?? '',
  holidayWorkDays: d.holidayWorkDays ?? '',
  note: d.note,
})

const read = (ctx: HttpRequestContext): Values => ({
  periodId: str(ctx.body.periodId),
  employeeId: str(ctx.body.employeeId),
  employedDays: str(ctx.body.employedDays),
  workedDays: str(ctx.body.workedDays),
  weekendDays: str(ctx.body.weekendDays),
  holidayDays: str(ctx.body.holidayDays),
  paidLeaveDays: str(ctx.body.paidLeaveDays),
  unpaidLeaveDays: str(ctx.body.unpaidLeaveDays),
  sickDays: str(ctx.body.sickDays),
  missingDayCode: str(ctx.body.missingDayCode),
  overtimeHours: str(ctx.body.overtimeHours),
  excessHours: str(ctx.body.excessHours),
  holidayWorkDays: str(ctx.body.holidayWorkDays),
  note: str(ctx.body.note),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.periodId ? { periodId: v.periodId } : {}),
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.employedDays ? { employedDays: Number(v.employedDays) } : {}),
    ...(v.workedDays ? { workedDays: Number(v.workedDays) } : {}),
    ...(v.weekendDays ? { weekendDays: Number(v.weekendDays) } : {}),
    ...(v.holidayDays ? { holidayDays: Number(v.holidayDays) } : {}),
    ...(v.paidLeaveDays ? { paidLeaveDays: Number(v.paidLeaveDays) } : {}),
    ...(v.unpaidLeaveDays ? { unpaidLeaveDays: Number(v.unpaidLeaveDays) } : {}),
    ...(v.sickDays ? { sickDays: Number(v.sickDays) } : {}),
    ...(v.missingDayCode ? { missingDayCode: v.missingDayCode } : {}),
    ...(v.overtimeHours ? { overtimeHours: v.overtimeHours } : {}),
    ...(v.excessHours ? { excessHours: v.excessHours } : {}),
    ...(v.holidayWorkDays ? { holidayWorkDays: v.holidayWorkDays } : {}),
    note: v.note,
  }) as TimesheetInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  employedDays: '0',
  workedDays: '0',
  weekendDays: '0',
  holidayDays: '0',
  paidLeaveDays: '0',
  unpaidLeaveDays: '0',
  sickDays: '0',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateTimesheet, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateTimesheet, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
  return respond.view('payroll::timesheets/delete', {
    record,
    title: record.note,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteTimesheet, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTimesheet, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
