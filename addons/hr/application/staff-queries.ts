/** Belge takibi, vardiya planı, organizasyon şeması ve çıkış uyarısı (contracts/staff.ts). */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetAssetHandover,
  GetEmploymentWarnings,
  GetOrgChart,
  GetShiftPlan,
  ListDocumentGaps,
  type AssetHandoverDto,
  type DocumentGapDto,
  type OrgUnitDto,
  type ShiftPlanCellDto,
  type ShiftPlanDto,
} from '../contracts/index.ts'
import { addDays, isDate } from '../domain/leave.ts'
import { spanMinutes, weekdayOf, workHours } from '../domain/shift.ts'
import { toAssetIssue, visibleAssetIssue } from './asset-issue.ts'
import { calendarOf } from './leave.ts'
import { staffScope } from './people.ts'
import type { EmployeeRow, StaffTables } from './rows.ts'
import type { ShiftRow } from './shift.ts'

/** Belge bu kadar gün kala "süresi doluyor" sayılır; hatırlatma da o gün gider. */
const EXPIRY_NOTICE_DAYS = 30

export async function documentGaps(t: StaffTables, employees: readonly EmployeeRow[], today: string): Promise<DocumentGapDto[]> {
  const [types, requirements, documents] = await Promise.all([
    t.documentTypes.find({ active: 1 }, { orderBy: [['name', 'asc']] }),
    t.documentRequirements.find({}),
    t.employeeDocuments.find({}),
  ])
  const needed = new Set(requirements.map((r) => `${r.type_id}:${r.position_id}`))
  const held = Map.groupBy(documents, (d) => `${d.employee_id}:${d.type_id}`)
  const limit = addDays(today, EXPIRY_NOTICE_DAYS)
  return employees.flatMap((e) =>
    types.flatMap((type): DocumentGapDto[] => {
      const base = { employeeId: e.id, employeeNumber: e.number, employeeName: e.name, typeId: type.id, typeName: type.name }
      // Süresiz belge her zaman geçerlidir.
      const last = (held.get(`${e.id}:${type.id}`) ?? []).sort((a, b) => (b.valid_until ?? '9999').localeCompare(a.valid_until ?? '9999'))[0]
      if (last) {
        if (!last.valid_until || last.valid_until > limit) return []
        return [{ ...base, state: last.valid_until < today ? 'expired' : 'expiring', documentId: last.id, validUntil: last.valid_until }]
      }
      const required = type.requirement === 'all' || (type.requirement === 'positions' && !!e.position_id && needed.has(`${type.id}:${e.position_id}`))
      return required ? [{ ...base, state: 'missing', documentId: null, validUntil: null }] : []
    })
  )
}

const DAY_COLUMNS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const
/** Resmî tatilde vardiya çalışmaz sayılmaz: tatil yalnızca hücrede yazar, kimin çalışacağı planlayanın kararıdır. */
export async function shiftWeek(t: StaffTables, employees: readonly EmployeeRow[], date: string): Promise<ShiftPlanDto> {
  const from = addDays(date, -weekdayOf(date))
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i))
  const to = days[6]!
  const [shifts, assignments, leaves, calendar] = await Promise.all([
    t.shifts.find({}),
    t.shiftAssignments.find({}),
    t.leaveRequests.find({ status: 'approved' }),
    calendarOf(t, from, to),
  ])
  const shiftById = new Map(shifts.map((s) => [s.id, s]))
  const holidays = new Map(calendar.map((d) => [d.date, d.holiday ?? '']))
  const describe = (s: ShiftRow) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    hours: `${s.start_time} - ${s.end_time}${spanMinutes({ startTime: s.start_time, endTime: s.end_time }) > 0 && s.end_time < s.start_time ? (' ' + __('(ertesi gün)')) : ''}, ${__('{hours} saat', { hours: workHours({ startTime: s.start_time, endTime: s.end_time, breakMinutes: s.break_minutes }) })}`,
  })
  return {
    from,
    days,
    rows: employees.map((e) => {
      const own = assignments.filter((a) => a.employee_id === e.id && a.start_date <= to && (!a.end_date || a.end_date >= from))
      const away = leaves.filter((l) => l.employee_id === e.id && l.half_day !== 1 && l.start_date <= to && l.end_date >= from)
      return {
        employeeId: e.id,
        name: e.name,
        number: e.number,
        cells: days.map((day, i): ShiftPlanCellDto => {
          const assigned = own.find((a) => a.start_date <= day && (!a.end_date || a.end_date >= day))
          const shift = assigned && shiftById.get(assigned.shift_id)
          return {
            date: day,
            shift: shift && shift[DAY_COLUMNS[i]!] === 1 ? describe(shift) : null,
            onLeave: away.some((l) => l.start_date <= day && l.end_date >= day),
            holiday: holidays.get(day) ?? '',
          }
        }),
      }
    }),
  }
}

/** Tutanağın başka modülden gelen bilgileri; infrastructure/adapters/handover.ts bağlar. */
export interface HandoverSource {
  company(): Promise<AssetHandoverDto['company']>
  userName(id: string): Promise<string>
}

export function staffQueryHandlers(t: StaffTables, source: HandoverSource) {
  const active = () => t.employees.find({ stage: 'active' }, { orderBy: [['name', 'asc']] })
  const gaps: QueryHandlerRegistration<Record<string, never>, DocumentGapDto[]> = {
    query: ListDocumentGaps,
    access: { permission: 'hr.employee-document.read' },
    async handle(_input, ctx) {
      const team = await staffScope(ctx, t, 'hr.employee-document.read-all')
      return documentGaps(t, (await active()).filter((e) => !team || team.includes(e.id)), localDate(ctx.now()))
    },
  }
  const plan: QueryHandlerRegistration<{ date?: string }, ShiftPlanDto> = {
    query: GetShiftPlan,
    access: { permission: 'hr.shift-assignment.read' },
    validate(input) {
      const r = new InputReader(input)
      const date = r.text('date', { max: 10 }) || undefined
      if (date && !isDate(date)) r.issues.push({ path: 'date', message: __('geçerli bir tarih değil') })
      r.done()
      return date ? { date } : {}
    },
    async handle({ date }, ctx) {
      const team = await staffScope(ctx, t, 'hr.shift-assignment.read-all')
      return shiftWeek(t, (await active()).filter((e) => !team || team.includes(e.id)), date ?? localDate(ctx.now()))
    },
  }
  const chart: QueryHandlerRegistration<Record<string, never>, OrgUnitDto[]> = {
    query: GetOrgChart,
    access: { permission: 'hr.department.read' },
    async handle() {
      const [departments, positions, employees] = await Promise.all([t.departments.find({}, { orderBy: [['code', 'asc']] }), t.positions.find({}), active()])
      const titles = new Map(positions.map((p) => [p.id, p.name]))
      const names = new Map(employees.map((e) => [e.id, e.name]))
      return departments.map((d) => {
        const people = employees.filter((e) => e.department_id === d.id)
        return {
          id: d.id,
          code: d.code,
          name: d.name,
          parentId: d.parent_id,
          managerName: names.get(d.manager_id ?? '') ?? '',
          people: people
            .map((e) => ({ id: e.id, name: e.name, position: titles.get(e.position_id ?? '') ?? '', manages: e.id === d.manager_id }))
            .sort((a, b) => Number(b.manages) - Number(a.manages) || a.name.localeCompare(b.name, 'tr')),
          positions: positions
            .filter((p) => p.department_id === d.id)
            .map((p) => ({ title: p.name, filled: employees.filter((e) => e.position_id === p.id).length, headcount: p.headcount })),
        }
      })
    },
  }
  const warnings: QueryHandlerRegistration<{ id: string }, readonly string[]> = {
    query: GetEmploymentWarnings,
    access: { permission: 'hr.employment.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }) {
      const row = await t.employments.findOne({ id })
      if (!row) throw new NotFoundError(__('İstihdam dönemi bulunamadı.'))
      if (row.status !== 'active') return []
      const assets = await t.assetIssues.find({ employee_id: row.employee_id, status: 'issued' })
      const expenses = await t.expenses.select({ where: { employee_id: row.employee_id, status: { in: ['submitted', 'pending_approval', 'approved'] } } })
      return [
        ...(assets.length ? [__('İade edilmemiş zimmet var: {assets}. İşten çıkarmadan önce iade alın.', { assets: assets.map((a) => `${a.item} (${a.number})`).join(', ') })] : []),
        ...(expenses.length ? [__('Sonuçlanmamış ya da ödenmemiş masraf talebi var: {number}.', { number: expenses.map((x) => x.number).join(', ') })] : []),
      ]
    },
  }
  const handover: QueryHandlerRegistration<{ id: string }, AssetHandoverDto> = {
    query: GetAssetHandover,
    access: { permission: 'hr.asset-issue.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const row = await t.assetIssues.findOne({ id })
      const employee = row && (await t.employees.findOne({ id: row.employee_id }))
      if (!employee || !(await visibleAssetIssue(ctx, t))(row)) throw new NotFoundError(__('Zimmet bulunamadı.'))
      const [department, position, issuedBy, company] = await Promise.all([
        t.departments.findOne({ id: employee.department_id ?? '' }),
        t.positions.findOne({ id: employee.position_id ?? '' }),
        row.issued_by_user_id ? source.userName(row.issued_by_user_id) : '',
        source.company(),
      ])
      return { asset: toAssetIssue(row), employeeName: employee.name, employeeNumber: employee.number, department: department?.name ?? '', position: position?.name ?? '', issuedBy, company }
    },
  }
  return [gaps, plan, chart, warnings, handover]
}
