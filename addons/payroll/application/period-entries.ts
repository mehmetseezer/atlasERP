/**
 * Ayın girişleri tek tabloda (ADR-0085): mesai, eksik gün ve o aya özel ödemeler. Kayıtlar modülün kendi komutlarıyla
 * yazılır; puantaj ve değişken giriş kuralları aynen geçerlidir. Bir satır reddedilirse hiçbiri yazılmaz.
 */
import { NotFoundError, ValidationError, __, amountText, decimalText, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandBus, type CommandHandlerRegistration, type InputIssue, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateAdjustment,
  DeleteAdjustment,
  GetPeriodEntries,
  ImportEntries,
  PreviewEntryImport,
  SavePeriodEntries,
  UpdateTimesheet,
  type EntryImportInput,
  type EntryImportPreviewDto,
  type PeriodEntryDto,
  type PeriodEntryInput,
  type TimesheetMissingDayCode,
} from '../contracts/index.ts'
import { tl } from '../domain/legal.ts'
import { recurringAmount, runsIn, type Basis } from '../domain/monthly-work.ts'
import type { AdjustmentRow } from './adjustment.ts'
import type { Ctx, PayrollDeps, Person } from './deps.ts'
import { fold, personColumn, personFinder, readAmount, readCount, readTable } from './entry-table.ts'
import type { ItemRow } from './item.ts'
import type { PeriodRow } from './period.ts'
import type { TimesheetRow } from './timesheet.ts'
import { monthPeople, requireAllPeople } from './timesheet-fill.ts'

const MAX_ROWS = 2000
const HOURS = { overtimeHours: 'overtime_hours', excessHours: 'excess_hours', holidayWorkDays: 'holiday_work_days' } as const
type HourKey = keyof typeof HOURS
const HOUR_KEYS = Object.keys(HOURS) as HourKey[]
const DECIMAL = /^\d{1,3}([.,]\d{1,2})?$/
/** Nedeni yazılmamış eksik günün kodu: rapor, ücretsiz izin, ikisi birden */
const defaultCode = (unpaid: number, sick: number) => (unpaid && sick ? '12' : sick ? '01' : unpaid ? '21' : '')
const same = (a: string | null | undefined, b: string | null | undefined) => tl(a || '0').equals(tl(b || '0'))

async function openPeriod({ t }: PayrollDeps, id: string): Promise<PeriodRow> {
  const period = await t.periods.findOne({ id })
  if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
  if (period.status !== 'open') throw new ValidationError(__('{month} dönemi açık değil; değişiklik için önce dönemi girişlere geri alın.', { month: period.month }))
  return period
}
const periodId = (r: InputReader) => r.text('periodId', { required: true, pattern: ID }) ?? ''

export function periodEntryHandlers(deps: PayrollDeps, commands: () => CommandBus) {
  const { t } = deps
  const list: QueryHandlerRegistration<{ periodId: string }, { isOpen: boolean; month: string; rows: readonly PeriodEntryDto[] }> = {
    query: GetPeriodEntries,
    access: { permission: 'payroll.timesheet.read' },
    validate(raw) {
      const r = new InputReader(raw)
      const value = { periodId: periodId(r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      await requireAllPeople(ctx)
      const period = await t.periods.findOne({ id: input.periodId })
      if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
      const people = new Map((await monthPeople(deps, period.month)).map((p) => [p.employeeId, p]))
      const canSeeItems = await ctx.can('payroll.adjustment.read')
      const [sheets, adjustments, recurring, items] = await Promise.all([t.timesheets.find({ period_id: period.id }), t.adjustments.find({ period_id: period.id }), t.recurringItems.find(), t.items.find()])
      const byId = new Map(items.map((i) => [i.id, i]))
      const item = (id: string, amount: string, isRecurring: boolean) => ({ name: byId.get(id)?.name ?? '', amount, kind: byId.get(id)?.kind as 'earning' | 'deduction', isRecurring })
      const rows = sheets.flatMap((s): PeriodEntryDto[] => {
        const p = people.get(s.employee_id)
        if (!p) return []
        const days = { sgk: s.sgk_days ?? 0, worked: s.worked_days ?? 0 }
        return [
          {
            timesheetId: s.id,
            version: s.version,
            employeeId: s.employee_id,
            number: p.number,
            name: p.name,
            department: p.department,
            sgkDays: days.sgk,
            workedDays: days.worked,
            unpaidLeaveDays: s.unpaid_leave_days ?? 0,
            sickDays: s.sick_days ?? 0,
            missingDayCode: s.missing_day_code ?? '',
            overtimeHours: s.overtime_hours ?? '',
            excessHours: s.excess_hours ?? '',
            holidayWorkDays: s.holiday_work_days ?? '',
            note: s.note,
            isManual: s.source === 'manual',
            items: canSeeItems
              ? [
                  ...adjustments.filter((a) => a.employee_id === s.employee_id).map((a) => item(a.item_id, a.amount, false)),
                  ...recurring.filter((x) => x.employee_id === s.employee_id && runsIn(x, period.month)).map((x) => item(x.item_id, recurringAmount(x.amount, x.basis as Basis, days).toDecimalString(), true)),
                ]
              : [],
          },
        ]
      })
      return { isOpen: period.status === 'open', month: period.month, rows: rows.sort((a, b) => a.number.localeCompare(b.number, 'tr')) }
    },
  }

  /** Değişen puantajı yazar; çalışılan gün, eksik günün tersine değişir. */
  async function writeSheet(sheet: TimesheetRow, x: PeriodEntryInput): Promise<boolean> {
    const daysChanged = (sheet.unpaid_leave_days ?? 0) !== x.unpaidLeaveDays || (sheet.sick_days ?? 0) !== x.sickDays
    const code = x.unpaidLeaveDays + x.sickDays === 0 ? '' : daysChanged && (x.missingDayCode ?? '') === (sheet.missing_day_code ?? '') ? defaultCode(x.unpaidLeaveDays, x.sickDays) : x.missingDayCode || defaultCode(x.unpaidLeaveDays, x.sickDays)
    const changed = daysChanged || code !== (sheet.missing_day_code ?? '') || HOUR_KEYS.some((k) => !same(sheet[HOURS[k]], x[k])) || (x.note ?? '') !== sheet.note
    if (!changed) return false
    const worked = sheet.employed_days - (sheet.weekend_days ?? 0) - (sheet.holiday_days ?? 0) - (sheet.paid_leave_days ?? 0) - x.unpaidLeaveDays - x.sickDays
    // Ay boyu raporlu ya da izinli kişide hafta tatilleri de eksik gündür.
    const weekend = Math.max(0, (sheet.weekend_days ?? 0) + Math.min(0, worked))
    const holiday = Math.max(0, (sheet.holiday_days ?? 0) + Math.min(0, worked + (sheet.weekend_days ?? 0)))
    await commands().dispatch(UpdateTimesheet, {
      id: sheet.id,
      version: x.version,
      periodId: sheet.period_id,
      employeeId: sheet.employee_id,
      employedDays: sheet.employed_days,
      workedDays: Math.max(0, worked),
      weekendDays: weekend,
      holidayDays: holiday,
      paidLeaveDays: sheet.paid_leave_days ?? 0,
      unpaidLeaveDays: x.unpaidLeaveDays,
      sickDays: x.sickDays,
      ...(code ? { missingDayCode: code as TimesheetMissingDayCode } : {}),
      ...Object.fromEntries(HOUR_KEYS.filter((k) => x[k] && !same(x[k], '0')).map((k) => [k, x[k]])),
      note: x.note ?? '',
    })
    return true
  }

  const save: CommandHandlerRegistration<{ periodId: string; rows: readonly PeriodEntryInput[] }, { changed: number }> = {
    command: SavePeriodEntries,
    access: { permission: 'payroll.timesheet.update' },
    validate(raw) {
      const r = new InputReader(raw)
      const id = periodId(r)
      const given = (raw as { rows?: unknown } | null)?.rows
      const issues: InputIssue[] = []
      const rows = (Array.isArray(given) ? given.slice(0, MAX_ROWS) : []).map((row: unknown): PeriodEntryInput => {
        const x = new InputReader(row)
        const timesheetId = x.text('timesheetId', { required: true, pattern: ID }) ?? ''
        const hours = Object.fromEntries(HOUR_KEYS.map((k) => [k, (x.text(k, { pattern: DECIMAL, patternMessage: __('en çok 2 ondalıklı sayı') }) ?? '').replace(',', '.')])) as Record<HourKey, string>
        const value = {
          timesheetId,
          version: x.int('version', { required: true, min: 1 }) ?? 0,
          unpaidLeaveDays: x.int('unpaidLeaveDays', { min: 0, max: 31 }) ?? 0,
          sickDays: x.int('sickDays', { min: 0, max: 31 }) ?? 0,
          missingDayCode: x.text('missingDayCode', { max: 2 }) ?? '',
          note: x.text('note', { max: 200 }) ?? '',
          ...hours,
        }
        issues.push(...x.issues.map((i) => ({ path: `${i.path}.${timesheetId}`, message: i.message })))
        return value
      })
      r.issues.push(...issues)
      if (!rows.length) r.issues.push({ path: 'rows', message: __('satır yok') })
      r.done()
      return { periodId: id, rows }
    },
    async handle(input, ctx) {
      const period = await openPeriod(deps, input.periodId)
      const sheets = new Map((await t.timesheets.find({ period_id: period.id })).map((s) => [s.id, s]))
      let changed = 0
      for (const row of input.rows) {
        const sheet = sheets.get(row.timesheetId)
        if (!sheet) throw new NotFoundError(__('Puantaj bulunamadı; sayfayı yenileyin.'))
        try {
          if (await writeSheet(sheet, row)) changed++
        } catch (error) {
          if (!(error instanceof ValidationError)) throw error
          const message = error.issues[0]?.message ?? error.message
          throw new ValidationError(__('{name}: {message}', { name: await deps.s.employeeName(sheet.employee_id), message }), error.issues.map((i) => ({ path: `${i.path}.${sheet.id}`, message: i.message })))
        }
      }
      ctx.audit.resource('payroll.period', period.id)
      return { changed }
    },
  }

  // --- Excel'den aktarma ------------------------------------------------------------------------

  interface Plan {
    readonly line: number
    readonly name: string
    readonly person: Person | undefined
    readonly sheet: TimesheetRow | undefined
    readonly entry: PeriodEntryInput | undefined
    readonly items: ReadonlyArray<{ readonly item: ItemRow; readonly amount: string; readonly old: readonly AdjustmentRow[] }>
    readonly changes: readonly string[]
    readonly problem: string
  }
  const COUNTS = {
    overtimeHours: [/^(fazla mesai|mesai)( saat(i)?)?( 50)?$/, () => __('Fazla mesai')],
    excessHours: [/^fazla sure(li|lerle)?( calisma)?( saat(i)?)?$/, () => __('Fazla süreli çalışma')],
    holidayWorkDays: [/^(tatil(de)? calisma(si)?|resmi tatil (calismasi|mesaisi)|bayram mesaisi)( gun(u)?)?$/, () => __('Tatilde çalışma')],
    unpaidLeaveDays: [/^(ucretsiz izin|eksik gun)( gun(u)?)?$/, () => __('Ücretsiz izin')],
    sickDays: [/^(rapor|istirahat|raporlu)( gun(u)?)?$/, () => __('Rapor')],
  } as const
  type CountKey = keyof typeof COUNTS
  const COUNT_KEYS = Object.keys(COUNTS) as CountKey[]

  async function plan(input: EntryImportInput, ctx: Ctx): Promise<{ problem: string; ignored: readonly string[]; plans: readonly Plan[] }> {
    await requireAllPeople(ctx)
    const period = await openPeriod(deps, input.periodId)
    const items = (await t.items.find({ is_active: 1 })) as ItemRow[]
    const table = readTable(input.content, (h) => personColumn(h) ?? COUNT_KEYS.find((k) => COUNTS[k][0].test(h)) ?? items.find((i) => fold(i.code) === h || fold(i.name) === h)?.id)
    const none = { ignored: table.ignored, plans: [] }
    if (!table.rows.length) return { ...none, problem: __('Tabloda satır yok. Başlık satırıyla birlikte yapıştırın.') }
    if (!table.columns.has('number') && !table.columns.has('name')) return { ...none, problem: __('Personel no ya da ad soyad sütunu bulunamadı.') }
    if (![...table.columns].some((c) => c !== 'number' && c !== 'name')) return { ...none, problem: __('Aktarılacak sütun yok. Sütun adı, ödeme ya da kesinti türünün adı ya da "Fazla mesai" gibi bir başlık olmalı.') }
    if (table.rows.length > MAX_ROWS) return { ...none, problem: __('Bir seferde en çok {max} satır aktarılır.', { max: MAX_ROWS }) }
    const find = personFinder(await monthPeople(deps, period.month))
    const sheets = new Map((await t.timesheets.find({ period_id: period.id })).map((s) => [s.employee_id, s]))
    const adjustments = await t.adjustments.find({ period_id: period.id })
    const plans = table.rows.map((row): Plan => {
      const { person, problem } = find(row)
      const sheet = person && sheets.get(person.employeeId)
      const base = { line: row.line, name: person?.name ?? row.cells.get('name') ?? row.cells.get('number') ?? '', person, sheet, entry: undefined, items: [], changes: [] }
      if (problem) return { ...base, problem }
      if (!sheet) return { ...base, problem: __('puantajı yok; önce "Puantajı yenile" düğmesine basın') }
      const issues: string[] = []
      const changes: string[] = []
      const counts = new Map<CountKey, string>()
      for (const key of COUNT_KEYS) {
        const cell = row.cells.get(key)
        if (cell === undefined) continue
        const value = readCount(cell)
        const isDay = key === 'unpaidLeaveDays' || key === 'sickDays'
        if (value === undefined || (isDay && (value.includes('.') || Number(value) > 31))) {
          issues.push(__('{column} okunamadı: "{value}"', { column: COUNTS[key][1](), value: cell }))
          continue
        }
        const old = isDay ? String((key === 'sickDays' ? sheet.sick_days : sheet.unpaid_leave_days) ?? 0) : (sheet[HOURS[key as HourKey]] ?? '0')
        counts.set(key, value)
        if (!same(old, value)) changes.push(same(old, '0') ? `${COUNTS[key][1]()} ${decimalText(value)}` : __('{what} {value} (önceki {old})', { what: COUNTS[key][1](), value: decimalText(value), old: decimalText(old) }))
      }
      const chosen: Array<Plan['items'][number]> = []
      for (const item of items) {
        const cell = row.cells.get(item.id)
        if (cell === undefined) continue
        const amount = readAmount(cell)
        if (amount === undefined) {
          issues.push(__('{column} okunamadı: "{value}"', { column: item.name, value: cell }))
          continue
        }
        const old = adjustments.filter((a) => a.item_id === item.id && a.employee_id === person!.employeeId)
        const before = old.reduce((sum, a) => sum.add(tl(a.amount)), tl('0'))
        if (before.equals(tl(amount))) continue
        chosen.push({ item, amount, old })
        changes.push(before.isZero() ? `${item.name} ${amountText(amount)}` : __('{what} {value} (önceki {old})', { what: item.name, value: amountText(amount), old: amountText(before.toDecimalString()) }))
      }
      const daysChange = (counts.has('unpaidLeaveDays') && Number(counts.get('unpaidLeaveDays')) !== (sheet.unpaid_leave_days ?? 0)) || (counts.has('sickDays') && Number(counts.get('sickDays')) !== (sheet.sick_days ?? 0))
      const entry: PeriodEntryInput | undefined = counts.size
        ? {
            timesheetId: sheet.id,
            version: sheet.version,
            unpaidLeaveDays: Number(counts.get('unpaidLeaveDays') ?? sheet.unpaid_leave_days ?? 0),
            sickDays: Number(counts.get('sickDays') ?? sheet.sick_days ?? 0),
            missingDayCode: sheet.missing_day_code ?? '',
            note: daysChange ? sourceText('Listeden aktarıldı') : sheet.note,
            ...Object.fromEntries(HOUR_KEYS.map((k) => [k, counts.get(k) ?? sheet[HOURS[k]] ?? ''])),
          }
        : undefined
      if (entry && entry.unpaidLeaveDays + entry.sickDays > sheet.employed_days) issues.push(__('eksik gün, istihdam gününü aşıyor'))
      return { ...base, entry, items: chosen, changes, problem: issues.join('; ') }
    })
    return { problem: '', ignored: table.ignored, plans }
  }
  const validate = (raw: unknown): EntryImportInput => {
    const r = new InputReader(raw)
    const value = { periodId: periodId(r), content: r.text('content', { required: true, max: 1_000_000 }) ?? '' }
    r.done()
    return value
  }
  const preview: QueryHandlerRegistration<EntryImportInput, EntryImportPreviewDto> = {
    query: PreviewEntryImport,
    access: { permission: 'payroll.adjustment.create' },
    validate,
    async handle(input, ctx) {
      const p = await plan(input, ctx)
      return {
        problem: p.problem,
        ignored: p.ignored,
        problemCount: p.plans.filter((x) => x.problem).length,
        changeCount: p.plans.filter((x) => !x.problem && x.changes.length).length,
        rows: p.plans.map(({ line, name, changes, problem }) => ({ line, name, changes, problem })),
      }
    },
  }
  const run: CommandHandlerRegistration<EntryImportInput, { people: number }> = {
    command: ImportEntries,
    access: { permission: 'payroll.adjustment.create' },
    validate,
    async handle(input, ctx) {
      const p = await plan(input, ctx)
      const bad = p.plans.filter((x) => x.problem).length
      if (p.problem) throw new ValidationError(p.problem, [])
      if (bad) throw new ValidationError(__('{count} satırda sorun var; düzeltip yeniden denetleyin.', { count: bad }), [])
      const changed = p.plans.filter((x) => x.changes.length)
      for (const x of changed) {
        if (x.entry) await writeSheet(x.sheet!, x.entry)
        for (const { item, amount, old } of x.items) {
          for (const a of old) await commands().dispatch(DeleteAdjustment, { id: a.id })
          if (!tl(amount).isZero()) await commands().dispatch(CreateAdjustment, { periodId: input.periodId, employeeId: x.person!.employeeId, itemId: item.id, amount, note: sourceText('Listeden aktarıldı') })
        }
      }
      ctx.audit.resource('payroll.period', input.periodId)
      return { people: changed.length }
    },
  }
  return { queries: [list, preview], commands: [save, run] }
}
