/**
 * İstihdam döneminin kuralları: işe başlatma, görev değişikliği ve işten çıkış. Personel kaydındaki durum, departman,
 * pozisyon ve yönetici buradan yazılır; kartta elle değişmez.
 */
import { ValidationError, __ } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { EmployeeHiredV1, EmployeeTerminatedV1, EmployeeUpdatedV1, type EmploymentInput } from '../contracts/index.ts'
import { addMonths, days, isDate } from '../domain/leave.ts'
import { accrue, annualType, balanceOf, holdsDates } from './leave.ts'
import type { EmployeeRow, EmploymentRow, EmploymentTables, LeaveTables } from './rows.ts'
import { loadSettings } from './settings.ts'

/** 4857 md. 15: deneme süresi iki ay, toplu iş sözleşmesiyle en çok dört aydır. */
const MAX_PROBATION_MONTHS = 4
const issue = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

export async function defaultProbationEnd(t: Pick<LeaveTables, 'settings'>, startDate: string): Promise<string | null> {
  const { probationMonths } = await loadSettings(t.settings)
  return probationMonths > 0 ? addMonths(startDate, probationMonths) : null
}

export async function assertEmploymentRules(t: EmploymentTables, input: EmploymentInput, before?: EmploymentRow): Promise<void> {
  const { employeeId, startDate, endDate, probationEnd, managerId, contractEnd, noticeOn } = input
  for (const [path, value] of Object.entries({ startDate, endDate, probationEnd, contractEnd, noticeOn })) if (value && !isDate(value)) throw issue(path, __('geçerli bir tarih değil'))
  if (before && employeeId !== before.employee_id) throw issue('employeeId', __('istihdam döneminin personeli değişmez; yeni dönem açın'))
  if (endDate && endDate < startDate) throw issue('endDate', __('işe giriş tarihinden önce olamaz'))
  if (contractEnd && input.contractType !== 'fixed') throw issue('contractEnd', __('yalnızca belirli süreli sözleşmede girilir'))
  if (contractEnd && contractEnd < startDate) throw issue('contractEnd', __('işe giriş tarihinden önce olamaz'))
  if (noticeOn && noticeOn < startDate) throw issue('noticeOn', __('işe giriş tarihinden önce olamaz'))
  if (noticeOn && endDate && noticeOn > endDate) throw issue('noticeOn', __('son çalışma gününden sonra olamaz'))
  if (probationEnd && (probationEnd < startDate || probationEnd > addMonths(startDate, MAX_PROBATION_MONTHS)))
    throw issue('probationEnd', __('işe girişten sonra ve en çok {MAX_PROBATION_MONTHS} ay içinde olmalı', { MAX_PROBATION_MONTHS }))
  if (managerId === employeeId) throw issue('managerId', __('personel kendi yöneticisi olamaz'))
  const seen = new Set<string>()
  for (let at: string | null = managerId ?? null; at && !seen.has(at); at = (await t.employees.findOne({ id: at }))?.manager_id ?? null) {
    if (at === employeeId) throw issue('managerId', __('seçilen kişi zaten bu personelin altında çalışıyor'))
    seen.add(at)
  }
  // Kural 9: bitmemiş tek dönem olur; yeni dönem öncekinin bitişinden sonra başlar.
  for (const other of await t.employments.find({ employee_id: employeeId })) {
    if (other.id === before?.id) continue
    if (other.status !== 'ended') throw issue('employeeId', __('personelin bitmemiş bir dönemi var: {number}', { number: other.number }))
    if (other.end_date && startDate <= other.end_date) throw issue('startDate', __('önceki dönemin bitişinden ({end_date}) sonra olmalı', { end_date: other.end_date }))
  }
  if (before?.status === 'active' && startDate !== before.start_date) {
    const granted = (await t.leaveEntitlements.find({ employee_id: employeeId, source: 'seniority' })).some((e) => e.granted_on >= before.start_date)
    if (granted) throw issue('startDate', __('kıdemden izin hak edilmiş; önce bu dönemin kıdem hak edişlerini silin'))
    const early = (await t.leaveRequests.find({ employee_id: employeeId })).some((r) => holdsDates(r) && r.start_date < startDate && r.start_date >= before.start_date)
    if (early) throw issue('startDate', __('bu tarihten önce başlayan izin var'))
  }
}

async function employeeOf(t: LeaveTables, employment: EmploymentRow): Promise<EmployeeRow> {
  const row = await t.employees.lockForUpdate({ id: employment.employee_id })
  if (!row) throw issue('employeeId', __('kayıt bulunamadı'))
  return row
}

const placement = (e: EmploymentRow) => ({ department_id: e.department_id, position_id: e.position_id, manager_id: e.manager_id, hired_on: e.start_date })

async function saveEmployee(t: LeaveTables, ctx: HandlerContext, before: EmployeeRow, values: Partial<EmployeeRow>): Promise<EmployeeRow> {
  const patch = { ...values, updated_at: ctx.now().toISOString() }
  const version = await t.employees.updateVersioned({ id: before.id }, before.version, patch)
  return { ...before, ...patch, version }
}

/** İşe başlatma: personel çalışan olur; geçmiş tarihli girişte dolan kıdem yıllarının izni hemen yazılır. */
export async function startEmployment(t: EmploymentTables, ctx: HandlerContext, employment: EmploymentRow): Promise<void> {
  const employee = await saveEmployee(t, ctx, await employeeOf(t, employment), { stage: 'active', left_on: null, ...placement(employment) })
  await accrue(t, ctx, employee, employment, localDate(ctx.now()))
  ctx.publish(
    EmployeeHiredV1,
    { employeeId: employee.id, employmentId: employment.id, departmentId: employment.department_id, positionId: employment.position_id, startDate: employment.start_date },
    { aggregateId: employee.id }
  )
}

/** Çalışan dönemdeki değişiklik personel kaydına yansır; departman, pozisyon ya da yönetici değişince olay yayımlanır. */
export async function syncEmployee(t: EmploymentTables, ctx: HandlerContext, after: EmploymentRow, before: EmploymentRow): Promise<void> {
  const moved = (['department_id', 'position_id', 'manager_id'] as const).some((k) => after[k] !== before[k])
  if (!moved && after.start_date === before.start_date) return
  await saveEmployee(t, ctx, await employeeOf(t, after), placement(after))
  if (moved)
    ctx.publish(
      EmployeeUpdatedV1,
      { employeeId: after.employee_id, departmentId: after.department_id, positionId: after.position_id, ...(after.manager_id ? { managerId: after.manager_id } : {}) },
      { aggregateId: after.employee_id }
    )
}

export async function assertTerminable(t: EmploymentTables, ctx: HandlerContext, row: EmploymentRow): Promise<void> {
  if (row.end_date! > localDate(ctx.now())) throw new ValidationError(__('Son çalışma günü gelmeden çıkış tamamlanamaz.'), [])
  const open = (await t.leaveRequests.find({ employee_id: row.employee_id })).find((r) => holdsDates(r) && (r.status !== 'approved' || r.end_date > row.end_date!))
  if (open)
    throw new ValidationError(
      open.status === 'approved' ? __('{number} izni son çalışma gününden sonra bitiyor; önce kısaltın ya da iptal edin.', { number: open.number }) : __('{number} izin talebi onay bekliyor; önce sonuçlandırın.', { number: open.number }),
      []
    )
}

/**
 * İşten çıkış: kullanılmayan yıllık izin son günde hesaplanır ve ücrete dönüştüğü için bakiyeden kapatılır
 * (4857 md. 59). Kalan günü döner.
 */
export async function endEmployment(t: EmploymentTables, ctx: HandlerContext, row: EmploymentRow): Promise<string> {
  const lastDay = row.end_date!
  const employee = await employeeOf(t, row)
  // Çıkış geç işlendiyse son günden sonra yazılmış kıdem hak edişi geçersizdir.
  for (const e of await t.leaveEntitlements.find({ employee_id: employee.id, source: 'seniority' }))
    if (e.granted_on > lastDay) await t.leaveEntitlements.delete({ id: e.id })
  await accrue(t, ctx, employee, row, lastDay)
  const { remaining } = await balanceOf(t, employee.id)
  const type = await annualType(t)
  if (type && !days(remaining).isZero()) {
    const now = ctx.now().toISOString()
    await t.leaveEntitlements.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      employee_id: employee.id,
      type_id: type.id,
      granted_on: lastDay,
      days: remaining.startsWith('-') ? remaining.slice(1) : `-${remaining}`,
      source: 'payout',
      seniority_year: null,
      notes: `${row.number} döneminin çıkışında kapandı`,
      version: 1,
      created_at: now,
      updated_at: now,
    })
  }
  await saveEmployee(t, ctx, employee, { stage: 'terminated', left_on: lastDay })
  const code = await t.terminationCodes.findOne({ id: row.termination_code_id! })
  ctx.publish(
    EmployeeTerminatedV1,
    { employeeId: employee.id, employmentId: row.id, terminationCode: code?.code ?? '', lastDay, remainingLeaveDays: remaining },
    { aggregateId: employee.id }
  )
  return remaining
}
