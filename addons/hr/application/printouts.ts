/** İK çıktılarının bilgileri (ADR-0083): çalışma belgesi, izin formu ve yıllık izin kayıt belgesi. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetLeaveForm, GetLeaveRegister, GetWorkCertificate, type LeaveFormDto, type LeaveRegisterDto, type WorkCertificateDto } from '../contracts/index.ts'
import { addDays, days, daysText } from '../domain/leave.ts'
import { balanceOf, calendarOf } from './leave.ts'
import { visibleLeaveRequest } from './people.ts'
import type { EmployeeRow, StaffTables } from './rows.ts'
import type { HandoverSource } from './staff-queries.ts'

const LEAVE = { permission: 'hr.leave-request.read' } as const
/** İzin dönüşü bu kadar gün içinde aranır. */
const RETURN_SEARCH = 30

const only =
  <K extends string>(key: K) =>
  (raw: unknown): Record<K, string> => {
    const r = new InputReader(raw)
    const value = r.text(key, { required: true, pattern: ID }) ?? ''
    r.done()
    return { [key]: value } as Record<K, string>
  }

export function printoutQueryHandlers(t: StaffTables, source: HandoverSource) {
  const facts = async (employee: EmployeeRow, place: { department_id: string | null; position_id: string | null } = employee) => {
    const [company, department, position] = await Promise.all([source.company(), t.departments.findOne({ id: place.department_id ?? '' }), t.positions.findOne({ id: place.position_id ?? '' })])
    return { company, employeeName: employee.name, employeeNumber: employee.number, department: department?.name ?? '', position: position?.name ?? '' }
  }
  const certificate: QueryHandlerRegistration<{ id: string }, WorkCertificateDto> = {
    query: GetWorkCertificate,
    access: { permission: 'hr.employment.read' },
    validate: only('id'),
    async handle({ id }, ctx) {
      const row = await t.employments.findOne({ id })
      const employee = row && (await t.employees.findOne({ id: row.employee_id }))
      if (!employee || row.status === 'draft') throw new NotFoundError(__('İstihdam dönemi bulunamadı.'))
      return { ...(await facts(employee, row)), sgkNo: row.sgk_no, startDate: row.start_date, endDate: row.status === 'ended' ? row.end_date : null, date: localDate(ctx.now()) }
    },
  }
  const form: QueryHandlerRegistration<{ id: string }, LeaveFormDto> = {
    query: GetLeaveForm,
    access: LEAVE,
    validate: only('id'),
    async handle({ id }, ctx) {
      const row = await t.leaveRequests.findOne({ id })
      const employee = row && (await visibleLeaveRequest(ctx, t))(row) ? await t.employees.findOne({ id: row.employee_id }) : undefined
      if (!row || !employee) throw new NotFoundError(__('İzin talebi bulunamadı.'))
      const type = await t.leaveTypes.findOne({ id: row.type_id })
      const after = addDays(row.end_date, 1)
      const back = (await calendarOf(t, after, addDays(after, RETURN_SEARCH))).find((d) => d.work > 0)?.date ?? after
      return {
        ...(await facts(employee)),
        number: row.number,
        typeName: type?.name ?? '',
        startDate: row.start_date,
        endDate: row.end_date,
        returnDate: row.half_day === 1 ? row.end_date : back,
        days: row.days ?? '',
        halfDay: row.half_day === 1,
        reason: row.reason,
        approverName: row.approver_user_id ? await source.userName(row.approver_user_id) : '',
        approved: row.status === 'approved',
        balance: type?.affects_annual === 1 ? await balanceOf(t, employee.id) : null,
        date: localDate(ctx.now()),
      }
    },
  }
  const register: QueryHandlerRegistration<{ employeeId: string }, LeaveRegisterDto> = {
    query: GetLeaveRegister,
    access: LEAVE,
    validate: only('employeeId'),
    async handle({ employeeId }, ctx) {
      const employee = await t.employees.findOne({ id: employeeId })
      if (!employee || !(await visibleLeaveRequest(ctx, t))({ employee_id: employeeId, approver_user_id: null })) throw new NotFoundError(__('Personel bulunamadı.'))
      const annual = new Set((await t.leaveTypes.find({ affects_annual: 1 })).map((x) => x.id))
      const [grants, used] = await Promise.all([t.leaveEntitlements.find({ employee_id: employeeId }), t.leaveRequests.find({ employee_id: employeeId, status: 'approved' })])
      let left = days('0')
      const rows = [
        ...grants.filter((g) => annual.has(g.type_id)).map((g) => ({ date: g.granted_on, kind: 'grant' as const, source: g.source ?? '', number: '', endDate: '', days: g.days })),
        ...used.filter((u) => annual.has(u.type_id)).map((u) => ({ date: u.start_date, kind: 'use' as const, source: '', number: u.number, endDate: u.end_date, days: u.days ?? '0' })),
      ]
        .sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind))
        .map((r) => {
          left = r.kind === 'grant' ? left.add(days(r.days)) : left.subtract(days(r.days))
          return { ...r, remaining: daysText(left) }
        })
      return { ...(await facts(employee)), hiredOn: employee.hired_on, balance: await balanceOf(t, employeeId), rows }
    },
  }
  return [certificate, form, register]
}
