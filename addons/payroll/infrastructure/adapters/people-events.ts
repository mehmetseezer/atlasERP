/** hr olayları (iş kuralı 7): puantaj yenilenir, ayrılan personele çıkış hesabı açılır. */
import type { SubscriberRegistry } from '@atlas/sdk'
import {
  EmployeeHiredV1,
  EmployeeTerminatedV1,
  LeaveApprovedV1,
  LeaveCancelledV1,
  parseEmployeeHiredV1,
  parseEmployeeTerminatedV1,
  parseLeaveApprovedV1,
  parseLeaveCancelledV1,
} from '@atlas/addon-hr/contracts'
import { OpenTermination } from '../../application/termination-calc.ts'
import { ApplyPeopleChange } from '../../application/timesheet-fill.ts'

export function registerPeopleEvents(subscribe: SubscriberRegistry): void {
  subscribe.register({
    name: 'payroll.employee-hired',
    event: EmployeeHiredV1,
    async handle({ payload }, ctx) {
      await ctx.commands.dispatch(ApplyPeopleChange, { employeeId: parseEmployeeHiredV1(payload).employeeId, reason: 'işe başladı' })
    },
  })
  subscribe.register({
    name: 'payroll.employee-terminated',
    event: EmployeeTerminatedV1,
    async handle({ payload }, ctx) {
      const e = parseEmployeeTerminatedV1(payload)
      await ctx.commands.dispatch(ApplyPeopleChange, { employeeId: e.employeeId, reason: 'işten ayrıldı' })
      await ctx.commands.dispatch(OpenTermination, { employeeId: e.employeeId, lastDay: e.lastDay, unusedLeaveDays: e.remainingLeaveDays })
    },
  })
  subscribe.register({
    name: 'payroll.leave-approved',
    event: LeaveApprovedV1,
    async handle({ payload }, ctx) {
      await ctx.commands.dispatch(ApplyPeopleChange, { employeeId: parseLeaveApprovedV1(payload).employeeId, reason: 'izni onaylandı ya da değişti' })
    },
  })
  subscribe.register({
    name: 'payroll.leave-cancelled',
    event: LeaveCancelledV1,
    async handle({ payload }, ctx) {
      await ctx.commands.dispatch(ApplyPeopleChange, { employeeId: parseLeaveCancelledV1(payload).employeeId, reason: 'izni iptal edildi' })
    },
  })
}
