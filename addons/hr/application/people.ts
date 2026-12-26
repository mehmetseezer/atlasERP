/**
 * Yönetici ve "ekibim" kuralı (Modül Kitapçığı hr, kural 4 ve kabul 6). Personelin yöneticisi istihdamındaki
 * yöneticidir; yoksa departmanının, o da yoksa üst departmanın yöneticisidir.
 */
import { matchesAny, type HandlerContext, type TableFilter } from '@atlas/sdk'
import type { DepartmentRow } from './department.ts'
import type { EmployeeRow, LeaveRequestRow, PeopleTables } from './rows.ts'

export type Viewer = Pick<HandlerContext, 'principal' | 'can'>

function resolver(employees: readonly EmployeeRow[], departments: readonly DepartmentRow[]) {
  const people = new Map(employees.map((e) => [e.id, e]))
  const units = new Map(departments.map((d) => [d.id, d]))
  return (employee: EmployeeRow): EmployeeRow | undefined => {
    const usable = (id: string | null | undefined) => {
      const found = id && id !== employee.id ? people.get(id) : undefined
      return found && found.stage !== 'terminated' ? found : undefined
    }
    const direct = usable(employee.manager_id)
    if (direct) return direct
    const seen = new Set<string>()
    for (let unit = units.get(employee.department_id ?? ''); unit && !seen.has(unit.id); unit = units.get(unit.parent_id ?? '')) {
      seen.add(unit.id)
      const manager = usable(unit.manager_id)
      if (manager) return manager
    }
    return undefined
  }
}

export async function managerOf(t: PeopleTables, employee: EmployeeRow): Promise<EmployeeRow | undefined> {
  return resolver(await t.employees.find({}), await t.departments.find({}))(employee)
}

/** Kullanıcının kendi personel kaydı ile doğrudan ve dolaylı astları. */
async function teamOf(t: PeopleTables, userId: string | null | undefined): Promise<Set<string>> {
  if (!userId) return new Set()
  const employees = await t.employees.find({})
  const manager = resolver(employees, await t.departments.find({}))
  const reports = new Map<string, string[]>()
  for (const e of employees) {
    const m = manager(e)
    if (m) reports.set(m.id, [...(reports.get(m.id) ?? []), e.id])
  }
  const team = new Set<string>()
  const queue = employees.filter((e) => e.user_id === userId).map((e) => e.id)
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (team.has(id)) continue
    team.add(id)
    queue.push(...(reports.get(id) ?? []))
  }
  return team
}

/** hr.employee.read-all izni olmayan kullanıcı kendisini ve ekibini görür; başkasının kaydı yokmuş gibi davranılır (404). */
export async function employeeScope(ctx: Viewer, t: PeopleTables): Promise<Array<TableFilter<EmployeeRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can('hr.employee.read-all'))) return [{}]
  return [{ id: { in: [...(await teamOf(t, ctx.principal?.userId))] } }]
}
export async function visibleEmployee(ctx: Viewer, t: PeopleTables): Promise<(row: Pick<EmployeeRow, 'id'>) => boolean> {
  const scope = await employeeScope(ctx, t)
  return (row) => matchesAny<EmployeeRow>(scope, row)
}

/** Görülebilen personelin kimlikleri: kendisi ve ekibi. `readAll` izni olan ve sistem herkesi görür (undefined). */
export async function staffScope(ctx: Viewer, t: PeopleTables, readAll: string): Promise<string[] | undefined> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(readAll))) return undefined
  return [...(await teamOf(t, ctx.principal?.userId))]
}

/** hr.leave-request.read-all izni olmayan kullanıcı kendisinin, ekibinin ve onayına gelen talepleri görür. */
export async function leaveRequestScope(ctx: Viewer, t: PeopleTables): Promise<Array<TableFilter<LeaveRequestRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can('hr.leave-request.read-all'))) return [{}]
  const me = ctx.principal?.userId
  return [{ employee_id: { in: [...(await teamOf(t, me))] } }, ...(me ? [{ approver_user_id: me }] : [])]
}
export async function visibleLeaveRequest(ctx: Viewer, t: PeopleTables): Promise<(row: Pick<LeaveRequestRow, 'employee_id' | 'approver_user_id'>) => boolean> {
  const scope = await leaveRequestScope(ctx, t)
  return (row) => matchesAny<LeaveRequestRow>(scope, row)
}

/** Talebi sonuçlandırabilen: atanan yönetici ya da İK (read-all); kişi kendi talebini sonuçlandıramaz. */
export async function canDecide(ctx: Viewer, row: Pick<LeaveRequestRow, 'approver_user_id'>, employee: Pick<EmployeeRow, 'user_id'> | undefined, readAll = 'hr.leave-request.read-all'): Promise<boolean> {
  if (ctx.principal?.kind === 'system') return true
  const me = ctx.principal?.userId
  if (!me || employee?.user_id === me) return false
  return row.approver_user_id === me || (await ctx.can(readAll))
}
