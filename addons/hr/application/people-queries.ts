/** Personel, yönetici, izin ve bakiye sorguları (contracts/people.ts). Hepsi kayıt kuralına uyar. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetEmployeeByUser,
  GetLeaveBalance,
  GetLeaveRequestCheck,
  GetLeaves,
  GetManagerOf,
  GetWorkCalendar,
  IsOnLeave,
  ListAbsentUsers,
  ListLeaveBalances,
  type EmployeeDto,
  type EmployeeManagerDto,
  type LeaveBalanceDto,
  type LeaveBalanceRowDto,
  type LeaveDto,
  type LeaveRequestCheckDto,
  type WorkCalendarDayDto,
} from '../contracts/index.ts'
import { days, isDate } from '../domain/leave.ts'
import { toEmployee } from './employee.ts'
import { balanceOf, calendarOf } from './leave.ts'
import { canDecide, managerOf, visibleEmployee, visibleLeaveRequest } from './people.ts'
import type { EmployeeRow, LeaveTables } from './rows.ts'

const EMPLOYEE = { permission: 'hr.employee.read' } as const
const LEAVE = { permission: 'hr.leave-request.read' } as const
/** Kişisel bilgi taşımayan, modüllerin her kullanıcı adına okuduğu sorgular */
const OPEN = { public: true } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

type Fields<K extends string> = Record<K, string>
/** Kimlik ve tarih alanlarından oluşan girdi */
const input =
  <K extends string>(ids: readonly K[], dates: readonly K[] = []) =>
  (raw: unknown): Fields<K> => {
    const r = new InputReader(raw)
    const out = {} as Fields<K>
    for (const k of ids) out[k] = r.text(k, { required: true, pattern: ID }) ?? ''
    for (const k of dates) {
      out[k] = r.text(k, { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) ?? ''
      if (DATE.test(out[k]) && !isDate(out[k])) r.issues.push({ path: k, message: __('geçerli bir tarih değil') })
    }
    r.done()
    return out
  }

type Ctx = Pick<HandlerContext, 'principal' | 'can'>

export function peopleQueryHandlers(t: LeaveTables) {
  async function employeeOf(ctx: Ctx, id: string): Promise<EmployeeRow> {
    const row = await t.employees.findOne({ id })
    if (!row || !(await visibleEmployee(ctx, t))(row)) throw new NotFoundError(__('Personel bulunamadı.'))
    return row
  }
  /** İzin bilgisi, izin taleplerinin kayıt kuralına uyar. */
  async function assertLeaveReadable(ctx: Ctx, employeeId: string) {
    if (!(await t.employees.findOne({ id: employeeId })) || !(await visibleLeaveRequest(ctx, t))({ employee_id: employeeId, approver_user_id: null }))
      throw new NotFoundError(__('Personel bulunamadı.'))
  }
  async function leavesOf(employeeId: string, from: string, to: string) {
    const rows = await t.leaveRequests.find({ employee_id: employeeId, status: 'approved' }, { orderBy: [['start_date', 'asc']] })
    return rows.filter((r) => r.start_date <= to && r.end_date >= from)
  }

  const byUser: QueryHandlerRegistration<Fields<'userId'>, EmployeeDto | null> = {
    query: GetEmployeeByUser,
    access: EMPLOYEE,
    validate: input(['userId']),
    async handle({ userId }, ctx) {
      const row = await t.employees.findOne({ user_id: userId })
      return row && (await visibleEmployee(ctx, t))(row) ? toEmployee(row) : null
    },
  }
  const manager: QueryHandlerRegistration<Fields<'employeeId'>, EmployeeManagerDto | null> = {
    query: GetManagerOf,
    access: EMPLOYEE,
    validate: input(['employeeId']),
    async handle({ employeeId }, ctx) {
      const found = await managerOf(t, await employeeOf(ctx, employeeId))
      return found ? { employeeId: found.id, name: found.name, userId: found.user_id } : null
    },
  }
  const leaves: QueryHandlerRegistration<Fields<'employeeId' | 'from' | 'to'>, LeaveDto[]> = {
    query: GetLeaves,
    access: LEAVE,
    validate: input<'employeeId' | 'from' | 'to'>(['employeeId'], ['from', 'to']),
    async handle({ employeeId, from, to }, ctx) {
      await assertLeaveReadable(ctx, employeeId)
      const types = new Map((await t.leaveTypes.find({})).map((x) => [x.id, x]))
      return (await leavesOf(employeeId, from, to)).map((r) => ({
        leaveRequestId: r.id,
        leaveTypeCode: types.get(r.type_id)?.code ?? '',
        isPaid: types.get(r.type_id)?.is_paid === 1,
        startDate: r.start_date,
        endDate: r.end_date,
        halfDay: r.half_day === 1,
        days: r.days ?? '0',
      }))
    },
  }
  const onLeave: QueryHandlerRegistration<Fields<'employeeId' | 'date'>, boolean> = {
    query: IsOnLeave,
    access: LEAVE,
    validate: input<'employeeId' | 'date'>(['employeeId'], ['date']),
    async handle({ employeeId, date }, ctx) {
      await assertLeaveReadable(ctx, employeeId)
      return (await leavesOf(employeeId, date, date)).length > 0
    },
  }
  const absent: QueryHandlerRegistration<Fields<'date'>, readonly string[]> = {
    query: ListAbsentUsers,
    access: OPEN,
    validate: input([], ['date']),
    async handle({ date }) {
      const rows = (await t.leaveRequests.find({ status: 'approved' })).filter((r) => r.half_day !== 1 && r.start_date <= date && r.end_date >= date)
      const away = new Set(rows.map((r) => r.employee_id))
      return (await t.employees.find({})).flatMap((e) => (away.has(e.id) && e.user_id ? [e.user_id] : []))
    },
  }
  const calendar: QueryHandlerRegistration<Fields<'from' | 'to'>, WorkCalendarDayDto[]> = {
    query: GetWorkCalendar,
    access: OPEN,
    validate: input([], ['from', 'to']),
    handle: ({ from, to }) => calendarOf(t, from, to),
  }
  const balance: QueryHandlerRegistration<Fields<'employeeId'>, LeaveBalanceDto> = {
    query: GetLeaveBalance,
    access: LEAVE,
    validate: input(['employeeId']),
    async handle({ employeeId }, ctx) {
      await assertLeaveReadable(ctx, employeeId)
      return balanceOf(t, employeeId)
    },
  }
  const balances: QueryHandlerRegistration<Record<string, never>, LeaveBalanceRowDto[]> = {
    query: ListLeaveBalances,
    access: LEAVE,
    async handle(_input, ctx) {
      const visible = await visibleLeaveRequest(ctx, t)
      const rows = (await t.employees.find({ stage: 'active' }, { orderBy: [['name', 'asc']] })).filter((e) => visible({ employee_id: e.id, approver_user_id: null }))
      const out: LeaveBalanceRowDto[] = []
      for (const e of rows) out.push({ ...(await balanceOf(t, e.id)), number: e.number, name: e.name, hiredOn: e.hired_on })
      return out
    },
  }
  const check: QueryHandlerRegistration<Fields<'id'>, LeaveRequestCheckDto> = {
    query: GetLeaveRequestCheck,
    access: LEAVE,
    validate: input(['id']),
    async handle({ id }, ctx) {
      const row = await t.leaveRequests.findOne({ id })
      if (!row || !(await visibleLeaveRequest(ctx, t))(row)) throw new NotFoundError(__('İzin talebi bulunamadı.'))
      const employee = await t.employees.findOne({ id: row.employee_id })
      const type = await t.leaveTypes.findOne({ id: row.type_id })
      const approver = row.approver_user_id ? await t.employees.findOne({ user_id: row.approver_user_id }) : undefined
      const annual = type?.affects_annual === 1 ? await balanceOf(t, row.employee_id, row.id) : null
      const warnings: string[] = []
      if (['draft', 'submitted', 'pending_approval'].includes(row.status)) {
        if (annual && days(annual.remaining).compare(days(row.days ?? '0')) < 0)
          warnings.push(__('Yıllık izin bakiyesi yetersiz: kalan {remaining} gün, istenen {days} gün.', { remaining: annual.remaining, days: row.days ?? '0' }))
        const years = new Set((await t.holidays.find({})).map((h) => h.date.slice(0, 4)))
        for (const year of new Set([row.start_date.slice(0, 4), row.end_date.slice(0, 4)]))
          if (!years.has(year)) warnings.push(__('{year} için resmî tatil girilmemiş; tatiller izin gününden düşülmedi.', { year }))
        if (row.status !== 'draft' && !row.approver_user_id) warnings.push(__('Personelin sistem kullanıcısı olan bir yöneticisi yok; talebi insan kaynakları onaylar.'))
      }
      return { employeeName: employee?.name ?? '', approverName: approver?.name ?? '', canDecide: await canDecide(ctx, row, employee), balance: annual, warnings }
    },
  }
  return [byUser, manager, leaves, onLeave, absent, calendar, balance, balances, check]
}
