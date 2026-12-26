/** Bordro kayıtlarının iş kuralları (iş kuralları 1, 7, 9); her kural yazmadan önce, aynı transaction'da çalışır. */
import { ConflictError, NotFoundError, ValidationError, type Money } from '@atlas/kernel'
import type { InputIssue } from '@atlas/sdk'
import { GarnishmentKindOptions, type AdjustmentInput, type AdvanceInput, type ContractInput, type GarnishmentInput, type ParameterInput, type PeriodInput, type TimesheetInput } from '../contracts/index.ts'
import { MONTH, monthEnd, paidDays } from '../domain/calendar.ts'
import { parameterIssue, tl } from '../domain/legal.ts'
import type { AdjustmentRow } from './adjustment.ts'
import type { AdvanceRow } from './advance.ts'
import type { ContractRow } from './contract.ts'
import type { GarnishmentRow } from './garnishment.ts'
import type { ParameterRow } from './parameter.ts'
import type { PeriodRow } from './period.ts'
import type { RecordRules } from './rules.ts'
import { loadSettings } from './settings.ts'
import type { PayrollTables } from './tables.ts'
import type { TimesheetRow } from './timesheet.ts'

const dmy = (date: string) => date.split('-').reverse().join('.')
const failOn = (issues: readonly InputIssue[]) => {
  if (issues.length) throw new ValidationError('Geçersiz girdi', [...issues])
}
const fail = (path: string, message: string): never => {
  throw new ValidationError('Geçersiz girdi', [{ path, message }])
}
/** Para alanı kuruştan küçük girilemez; sessizce yuvarlanmaz. */
const isKurus = (value: string | undefined) => !value || !/\.\d{2}0*[1-9]/.test(value)
const kurus = (path: string, value: string | undefined): InputIssue[] => (isKurus(value) ? [] : [{ path, message: 'en çok 2 ondalık' }])

async function openPeriod(t: PayrollTables, id: string) {
  const period = await t.periods.lockForUpdate({ id })
  if (!period) throw new NotFoundError('Bordro dönemi bulunamadı.')
  if (period.status !== 'open') throw new ConflictError(`${period.month} dönemi açık değil; değişiklik için önce dönemi girişlere geri alın.`)
  return period
}

export const parameterRules = (t: PayrollTables): RecordRules<ParameterInput, ParameterRow> => ({
  async write(input, _ctx, before) {
    const issues: InputIssue[] = []
    const wrong = parameterIssue(input.name, input.value)
    if (wrong) issues.push({ path: 'value', message: wrong })
    if (input.validTo && input.validTo < input.validFrom) issues.push({ path: 'validTo', message: 'başlangıçtan önce olamaz' })
    const same = (await t.parameters.find({ name: input.name, valid_from: input.validFrom })).find((r) => r.id !== before?.id)
    if (same) issues.push({ path: 'validFrom', message: 'bu parametrenin aynı tarihte başlayan değeri var' })
    failOn(issues)
    return {}
  },
})

export const periodRules = (t: PayrollTables): RecordRules<PeriodInput, PeriodRow> => ({
  async write(input, _ctx, before) {
    if (!MONTH.test(input.month)) fail('month', 'YYYY-AA biçiminde olmalı')
    if (before && before.month !== input.month) fail('month', 'puantajı doldurulmuş dönemin ayı değişmez; dönemi silip yenisini açın')
    if (!before && (await t.periods.count({ month: input.month }))) fail('month', 'bu ayın dönemi zaten var')
    if (!before && (await t.periods.total({ where: { month: { from: input.month } } }))) fail('month', 'daha sonraki bir dönem açılmış; dönemler sırayla açılır')
    if (input.paymentDate) return {}
    const { paymentDay } = await loadSettings(t.settings)
    const end = monthEnd(input.month)
    if (!paymentDay) return { payment_date: end }
    const next = new Date(Date.parse(end) + 86_400_000).toISOString().slice(0, 7)
    return { payment_date: `${next}-${String(paymentDay).padStart(2, '0')}` }
  },
  async remove(row) {
    if (await t.adjustments.count({ period_id: row.id })) throw new ConflictError('Dönemin değişken girişleri var; önce onları silin.')
    const retro = await t.retroRuns.find({ period_id: row.id })
    if (retro.length) throw new ConflictError(`Dönemde ödenecek fark bordrosu var (${retro.map((r) => r.number).join(', ')}); önce onayını geri alın.`)
    for (const sheet of await t.timesheets.find({ period_id: row.id })) await t.timesheets.delete({ id: sheet.id })
  },
})

const DAYS = ['employed_days', 'worked_days', 'weekend_days', 'holiday_days', 'paid_leave_days', 'unpaid_leave_days', 'sick_days', 'missing_day_code'] as const
export const timesheetRules = (t: PayrollTables): RecordRules<TimesheetInput, TimesheetRow> => ({
  async write(input, _ctx, before) {
    const period = await openPeriod(t, input.periodId)
    if (before && before.period_id !== input.periodId) fail('periodId', 'puantajın dönemi değişmez')
    if (before && before.employee_id !== input.employeeId) fail('employeeId', 'puantajın personeli değişmez')
    if (!before && (await t.timesheets.count({ period_id: period.id, employee_id: input.employeeId }))) fail('employeeId', 'bu dönemde puantajı zaten var')
    const issues: InputIssue[] = []
    const unpaid = input.unpaidLeaveDays ?? 0
    const sick = input.sickDays ?? 0
    const parts = (input.workedDays ?? 0) + (input.weekendDays ?? 0) + (input.holidayDays ?? 0) + (input.paidLeaveDays ?? 0) + unpaid + sick
    if (parts !== input.employedDays) issues.push({ path: 'employedDays', message: `günlerin toplamı ${parts}, istihdam günüyle aynı olmalı` })
    if (input.employedDays > Number(monthEnd(period.month).slice(8))) issues.push({ path: 'employedDays', message: 'ayın gününü aşamaz' })
    if (unpaid + sick > 0 && !input.missingDayCode) issues.push({ path: 'missingDayCode', message: 'eksik gün varken zorunlu' })
    if (unpaid + sick === 0 && input.missingDayCode) issues.push({ path: 'missingDayCode', message: 'eksik gün yokken boş olmalı' })
    const values = [input.employedDays, input.workedDays, input.weekendDays, input.holidayDays, input.paidLeaveDays, input.unpaidLeaveDays, input.sickDays, input.missingDayCode]
    const changed = !before || DAYS.some((key, i) => (before[key] ?? 0) !== (values[i] ?? 0))
    if (changed && (!input.note?.trim() || (before?.source === 'auto' && input.note === before.note))) issues.push({ path: 'note', message: 'günler elle değişince gerekçe zorunlu' })
    failOn(issues)
    const { dayBasis } = await loadSettings(t.settings)
    return {
      source: changed ? 'manual' : before.source,
      sgk_days: paidDays(period.month, { employedDays: input.employedDays, unpaidLeaveDays: unpaid, sickDays: sick }, dayBasis),
    }
  },
  remove: async (row) => void (await openPeriod(t, row.period_id)),
})

export const adjustmentRules = (t: PayrollTables): RecordRules<AdjustmentInput, AdjustmentRow> => ({
  async write(input, _ctx, before) {
    failOn(kurus('amount', input.amount))
    if (before && before.period_id !== input.periodId) await openPeriod(t, before.period_id)
    const period = await openPeriod(t, input.periodId)
    if (!(await t.timesheets.count({ period_id: period.id, employee_id: input.employeeId }))) fail('employeeId', `${period.month} döneminde puantajı yok`)
    const item = await t.items.findOne({ id: input.itemId })
    if (item?.is_active !== 1 && before?.item_id !== input.itemId) fail('itemId', 'etkin değil')
    return {}
  },
  remove: async (row) => void (await openPeriod(t, row.period_id)),
})

/** Kesinleşmiş bordrolarda kesilen kısım */
const used = (total: string, remaining: string | null): Money => tl(total).subtract(tl(remaining))
async function requireUnused(t: PayrollTables, id: string) {
  if (await t.slipLines.count({ source_id: id })) throw new ConflictError('Bordroda kesintisi var; silinemez.')
}

export const advanceRules = (t: PayrollTables): RecordRules<AdvanceInput, AdvanceRow> => ({
  async write(input, _ctx, before) {
    failOn(kurus('amount', input.amount))
    if (!before) return { remaining: tl(input.amount).toDecimalString() }
    if (before.employee_id !== input.employeeId && (await t.slipLines.count({ source_id: before.id }))) fail('employeeId', 'bordroda kesintisi olan avansın personeli değişmez')
    const left = tl(input.amount).subtract(used(before.amount, before.remaining))
    if (left.isNegative()) fail('amount', `kesilmiş tutarın (${used(before.amount, before.remaining).toDecimalString()}) altına inemez`)
    return { remaining: left.toDecimalString() }
  },
  remove: (row) => requireUnused(t, row.id),
})

export const garnishmentRules = (t: PayrollTables): RecordRules<GarnishmentInput, GarnishmentRow> => ({
  async write(input, _ctx, before) {
    failOn([...kurus('total', input.total), ...kurus('monthlyAmount', input.monthlyAmount)])
    const locked = before && (await t.slipLines.count({ source_id: before.id }))
    if (locked && before.employee_id !== input.employeeId) fail('employeeId', 'bordroda kesintisi olan dosyanın personeli değişmez')
    if (locked && before.kind !== input.kind) fail('kind', `bordroda kesintisi var; ${GarnishmentKindOptions.find((o) => o.value === before.kind)?.label ?? ''} olarak kalmalı`)
    if (input.kind !== 'execution') return { remaining: null }
    const taken = before?.total ? used(before.total, before.remaining) : tl('0')
    const left = tl(input.total).subtract(taken)
    if (left.isNegative()) fail('total', `kesilmiş tutarın (${taken.toDecimalString()}) altına inemez`)
    return { remaining: left.toDecimalString() }
  },
  remove: (row) => requireUnused(t, row.id),
})

export const contractRules = (t: PayrollTables): RecordRules<ContractInput, ContractRow> => ({
  async write(input, _ctx, before) {
    const issues = [...kurus('amount', input.amount), ...kurus('openingTaxBase', input.openingTaxBase)]
    if (!input.isMinimumWage && !input.amount) issues.push({ path: 'amount', message: 'asgari ücretli değilse zorunlu' })
    if (input.isMinimumWage && input.wageType === 'net') issues.push({ path: 'wageType', message: 'asgari ücret brüt tanımlanır' })
    if (input.incentiveId && input.sgkStatus !== 'normal') issues.push({ path: 'incentiveId', message: 'yalnızca normal (4/a) sigortalıya uygulanır' })
    const others = (await t.contracts.find({ employee_id: input.employeeId })).filter((c) => c.id !== before?.id)
    if (others.some((c) => c.valid_from === input.validFrom)) issues.push({ path: 'validFrom', message: 'bu tarihte başlayan tanımı var' })
    else if (others.some((c) => c.valid_from < input.validFrom) && !input.validFrom.endsWith('-01')) issues.push({ path: 'validFrom', message: 'ücret değişikliği ayın ilk günü başlar' })
    failOn(issues)
    if (before) await requireOpen(t, before)
    // Geçmişe dönük tanım, kesinleşmiş ayın bordrosuyla çelişir.
    const month = input.validFrom.slice(0, 7)
    const closed = await t.slips.select({ where: { employee_id: input.employeeId, month: { from: month } }, orderBy: [['month', 'desc']], limit: 1 })
    if (closed[0]) fail('validFrom', `${closed[0].month} bordrosu hesaplanmış; tanım bu aydan sonra başlamalı`)
    return {}
  },
  remove: (row) => requireOpen(t, row),
})
async function requireOpen(t: PayrollTables, row: ContractRow) {
  if (await t.slips.count({ contract_id: row.id })) throw new ConflictError(`${dmy(row.valid_from)} tarihli tanım bordroda kullanılmış; değiştirmek yerine yeni tarihli tanım ekleyin.`)
}
