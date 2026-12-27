/** İzin kuralları: çalışma takvimi, bakiye, kıdem hak edişi ve talebin denetimi (kural 1-3). */
import { ValidationError, __ } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { addYears, ageOn, annualLeaveDays, addDays, days, daysText, isDate, leaveDays, spanDays, sumDays, workCalendar, type AnnualLeaveRules, type CalendarDay } from '../domain/leave.ts'
import type { LeaveBalanceDto } from '../contracts/index.ts'
import type { LeaveTypeRow } from './leave-type.ts'
import type { EmployeeRow, EmploymentRow, LeaveRequestRow, LeaveTables } from './rows.ts'
import { loadSettings } from './settings.ts'

export const ANNUAL_RULES_PARAMETER = 'hr.annual-leave.rules'
/** Onaylanmayı bekleyen talepler bakiyeyi ve tarihleri tutar. */
const WAITING = ['submitted', 'pending_approval']
export const holdsDates = (row: LeaveRequestRow) => row.status === 'approved' || WAITING.includes(row.status)
const MAX_SPAN = 731

const issue = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

export async function calendarOf(t: Pick<LeaveTables, 'holidays' | 'settings'>, from: string, to: string): Promise<CalendarDay[]> {
  if (to < from) throw issue('endDate', __('başlangıçtan önce olamaz'))
  if (spanDays(from, to) > MAX_SPAN) throw issue('endDate', __('en çok iki yıllık aralık verilebilir'))
  const settings = await loadSettings(t.settings)
  const holidays = (await t.holidays.find({})).map((h) => ({ date: h.date, name: h.name, halfDay: h.half_day === 1 }))
  return workCalendar(from, to, { saturday: settings.saturdayWorkday, sunday: settings.sundayWorkday }, holidays)
}

/** Yıllık izin bakiyesi: bütün hak edişler − onaylı izinler − onay bekleyen talepler. `except` sayılmayacak taleptir. */
export async function balanceOf(t: LeaveTables, employeeId: string, except?: string): Promise<LeaveBalanceDto> {
  const annual = new Set((await t.leaveTypes.find({ affects_annual: 1 })).map((x) => x.id))
  const granted = (await t.leaveEntitlements.find({ employee_id: employeeId })).filter((e) => annual.has(e.type_id))
  const requests = (await t.leaveRequests.find({ employee_id: employeeId })).filter((r) => annual.has(r.type_id) && r.id !== except)
  const entitled = sumDays(granted.map((e) => e.days))
  const used = sumDays(requests.filter((r) => r.status === 'approved').map((r) => r.days ?? '0'))
  const pending = sumDays(requests.filter((r) => WAITING.includes(r.status)).map((r) => r.days ?? '0'))
  return { employeeId, entitled: daysText(entitled), used: daysText(used), pending: daysText(pending), remaining: daysText(entitled.subtract(used).subtract(pending)) }
}

/** Kıdem hak edişinin yazılacağı tür: yıllık izin bakiyesinden düşen ilk etkin tür. */
export async function annualType(t: Pick<LeaveTables, 'leaveTypes'>): Promise<LeaveTypeRow | undefined> {
  const types = await t.leaveTypes.find({ affects_annual: 1, is_active: 1 }, { orderBy: [['created_at', 'asc']] })
  return types.find((x) => x.code === 'YILLIK') ?? types[0]
}

/**
 * Yıl dönümü gelen kıdem yıllarının hak edişini yazar; var olan yıl yeniden yazılmaz. Aynı işverendeki önceki
 * dönemlerin süresi kıdeme eklenir (4857 md. 54), önceki dönemde dolan yıllar tekrar verilmez.
 */
export async function accrue(t: LeaveTables, ctx: HandlerContext, employee: EmployeeRow, employment: EmploymentRow, until: string): Promise<number> {
  const type = await annualType(t)
  if (!type) return 0
  const { accrualFrom } = await loadSettings(t.settings)
  const earlier = (await t.employments.find({ employee_id: employee.id, status: 'ended' })).filter((x) => x.id !== employment.id && x.end_date)
  const start = addDays(employment.start_date, -earlier.reduce((total, x) => total + spanDays(x.start_date, x.end_date!), 0))
  const have = new Set((await t.leaveEntitlements.find({ employee_id: employee.id, source: 'seniority' })).map((e) => e.seniority_year))
  let written = 0
  for (let year = 1, due = addYears(start, 1); due <= until; due = addYears(start, ++year)) {
    if (have.has(year) || due < employment.start_date || (accrualFrom && due < accrualFrom)) continue
    const rules = await ctx.parameters.require<AnnualLeaveRules>(ANNUAL_RULES_PARAMETER, due)
    const now = ctx.now().toISOString()
    await t.leaveEntitlements.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      employee_id: employee.id,
      type_id: type.id,
      granted_on: due,
      days: String(annualLeaveDays(rules, year, ageOn(employee.birth_date, due))),
      source: 'seniority',
      seniority_year: year,
      notes: '',
      version: 1,
      created_at: now,
      updated_at: now,
    })
    written++
  }
  return written
}

export type LeavePlan = Pick<LeaveRequestRow, 'employee_id' | 'type_id' | 'start_date' | 'end_date' | 'half_day'>

/** Talebin gün sayısı; tarih, tür ve istihdam kuralları tutmuyorsa hata. */
export async function planLeave(t: LeaveTables, plan: LeavePlan): Promise<string> {
  if (!isDate(plan.start_date)) throw issue('startDate', __('geçerli bir tarih değil'))
  if (!isDate(plan.end_date)) throw issue('endDate', __('geçerli bir tarih değil'))
  const type = await t.leaveTypes.findOne({ id: plan.type_id })
  if (!type) throw issue('typeId', __('kayıt bulunamadı'))
  const employment = await t.employments.findOne({ employee_id: plan.employee_id, status: 'active' })
  if (!employment) throw issue('employeeId', __('çalışan personel değil; önce istihdam dönemi başlatılmalı'))
  if (plan.start_date < employment.start_date) throw issue('startDate', __('işe giriş tarihinden önce olamaz'))
  if (employment.end_date && plan.end_date > employment.end_date) throw issue('endDate', __('son çalışma gününden sonra olamaz'))
  if (plan.half_day && plan.start_date !== plan.end_date) throw issue('halfDay', __('yarım gün yalnızca tek günlük izinde seçilir'))
  const total = leaveDays(await calendarOf(t, plan.start_date, plan.end_date), { halfDay: plan.half_day === 1, calendarDays: type.calendar_days === 1 })
  if (days(total).isZero()) throw issue('endDate', __('seçilen tarihlerde iş günü yok'))
  if (type.max_days && days(total).compare(days(type.max_days)) > 0) throw issue('endDate', __('"{name}" en çok {max_days} gündür (hesaplanan: {total})', { name: type.name, max_days: type.max_days, total }))
  return total
}

/** Onaya giden talep: tarihler çakışmaz; yıllık izinde bakiye yeter ya da avans izin ayarı açıktır. */
export async function assertRequestable(t: LeaveTables, row: LeaveRequestRow): Promise<void> {
  const type = await t.leaveTypes.findOne({ id: row.type_id })
  if (type?.is_active !== 1) throw issue('typeId', __('bu izin türü artık kullanılmıyor'))
  const clash = (await t.leaveRequests.find({ employee_id: row.employee_id })).find((r) => r.id !== row.id && holdsDates(r) && r.start_date <= row.end_date && r.end_date >= row.start_date)
  if (clash) throw new ValidationError(__('Bu tarihlerde başka bir izin var: {number}.', { number: clash.number }), [{ path: 'startDate', message: __('{number} ile çakışıyor', { number: clash.number }) }])
  if (type.affects_annual !== 1 || (await loadSettings(t.settings)).allowAdvance) return
  const { remaining } = await balanceOf(t, row.employee_id, row.id)
  if (days(remaining).compare(days(row.days ?? '0')) < 0)
    throw new ValidationError(__('Yıllık izin bakiyesi yetersiz: kalan {remaining} gün, istenen {days} gün. Avans izin, İnsan kaynakları ayarlarından açılır.', { remaining, days: row.days ?? '0' }), [])
}
