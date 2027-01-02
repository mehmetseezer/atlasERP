/** Bordronun başka modüllerden okuduğu bilgiler ve verdiği işler. finance isteğe bağlıdır. */
import { AuthorizationError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { GetCompany, ListUsers } from '@atlas/addon-base/contracts'
import { CancelPaymentRequest, CreatePaymentRequest, ListPaymentRequests } from '@atlas/addon-finance/contracts'
import { GetEmployee, GetEmployeeIdentity, GetLeaves, GetMyStaff, GetWorkCalendar, ListDepartments, ListEmployees, ListEmployments, RecordIdentityView, RevealEmployeeIdentity } from '@atlas/addon-hr/contracts'
import type { PayrollServices } from '../../application/deps.ts'

export interface Buses {
  readonly queries: QueryBus
  readonly commands: CommandBus
  ready(module: 'finance'): boolean
}
const SLIP = 'payroll.slip'

/** finance kendi iznini ister; kullanıcıya neyin eksik olduğu söylenir. */
async function explain<T>(permission: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthorizationError) throw new AuthorizationError(__('Bordro, ödeme taleplerini finansta açar; rolünüzde "{permission}" izni de olmalı.', { permission }), { cause: error })
    throw error
  }
}

export const payrollServices = (bus: () => Buses): PayrollServices => ({
  async people(from, to) {
    const { queries } = bus()
    const [employees, employments, departments] = await Promise.all([queries.ask(ListEmployees, {}), queries.ask(ListEmployments, {}), queries.ask(ListDepartments, {})])
    return employees
      .flatMap((e) => {
        const own = employments
          .filter((x) => x.employeeId === e.id && x.status !== 'draft' && x.startDate <= to && (x.status !== 'ended' || !x.endDate || x.endDate >= from))
          .sort((a, b) => (a.startDate < b.startDate ? -1 : 1))
        const last = own.at(-1)
        if (!last) return []
        // Masraf merkezi boşsa üst departmandan gelir.
        const byId = new Map(departments.map((d) => [d.id, d]))
        const department = byId.get(last.departmentId)
        let holder = department
        for (let i = 0; holder && !holder.costCenter && holder.parentId && i < departments.length; i++) holder = byId.get(holder.parentId)
        return [
          {
            employeeId: e.id,
            number: e.number,
            name: e.name,
            department: department?.name ?? '',
            costCenter: holder?.costCenter ?? '',
            sgkWorkplace: last.sgkWorkplace,
            sgkNo: last.sgkNo,
            email: e.email,
            userId: e.userId,
            // Belirli süreli sözleşmenin planlanan bitişi, personel ayrılana kadar sayılmaz.
            employments: own.map((x) => ({ startDate: x.startDate, endDate: x.status === 'ended' ? x.endDate : null })),
            unusedLeaveDays: last.remainingLeave,
          },
        ]
      })
      .sort((a, b) => (a.number < b.number ? -1 : 1))
  },
  calendar: (from, to) => bus().queries.ask(GetWorkCalendar, { from, to }),
  leaves: async (employeeId, from, to) =>
    (await bus().queries.ask(GetLeaves, { employeeId, from, to })).map((l) => ({ code: l.leaveTypeCode, isPaid: l.isPaid, startDate: l.startDate, endDate: l.endDate, halfDay: l.halfDay })),
  async letterhead() {
    const c = await bus().queries.ask(GetCompany, {})
    const facts = [
      { label: __('Vergi dairesi / no'), value: `${c.taxOffice} ${c.taxNumber}`.trim() },
      { label: __('Telefon'), value: c.phone },
    ]
    return { name: c.legalName, address: c.address, logoUrl: c.logoUrl, facts: facts.filter((f) => f.value) }
  },
  employeeName: async (id) => (await bus().queries.ask(GetEmployee, { id })).name,
  maskedIban: async (employeeId) => (await bus().queries.ask(GetEmployeeIdentity, { employeeId })).iban,
  recordIbanView: (employeeId) => bus().commands.dispatch(RecordIdentityView, { employeeId }),
  iban: async (employeeId) => (await bus().queries.ask(RevealEmployeeIdentity, { employeeId })).iban,
  async unpaidSources() {
    if (!bus().ready('finance')) return null
    try {
      return new Set((await bus().queries.ask(ListPaymentRequests, { status: 'open' })).filter((r) => r.sourceType.startsWith('payroll.')).map((r) => r.sourceId))
    } catch (error) {
      if (error instanceof AuthorizationError) return null
      throw error
    }
  },
  async users() {
    try {
      return (await bus().queries.ask(ListUsers, {})).filter((u) => u.isActive).map((u) => ({ value: u.id, label: u.name }))
    } catch (error) {
      if (error instanceof AuthorizationError) return []
      throw error
    }
  },
  myEmployeeId: async () => (await bus().queries.ask(GetMyStaff, {}))?.employee.id,
  payments: () =>
    bus().ready('finance')
      ? {
          request: (o) =>
            explain('finance.payment-request.create', async () => {
              await bus().commands.dispatch(CreatePaymentRequest, { payeeName: o.payee, amount: o.amount, dueDate: o.dueDate, description: o.description, sourceType: o.sourceType ?? SLIP, sourceId: o.sourceId, sourceNo: o.sourceNo })
            }),
          cancel: (sourceId, sourceType = SLIP) => explain('finance.payment-request.create', () => bus().commands.dispatch(CancelPaymentRequest, { sourceType, sourceId })),
        }
      : undefined,
})
