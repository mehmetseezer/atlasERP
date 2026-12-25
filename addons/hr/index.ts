/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { hrTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { departmentCommandHandlers, departmentQueryHandlers } from './application/department.ts'
import { departmentRefs } from './infrastructure/adapters/department-refs.ts'
import { positionCommandHandlers, positionQueryHandlers } from './application/position.ts'
import { positionRefs } from './infrastructure/adapters/position-refs.ts'
import { EmployeeSequence, employeeCommandHandlers, employeeQueryHandlers } from './application/employee.ts'
import { employeeRefs } from './infrastructure/adapters/employee-refs.ts'
import { employeeLinkQueryHandlers } from './application/employee-links.ts'
import { employeeLinks } from './infrastructure/adapters/employee-links.ts'
import { employeeReportQueryHandlers } from './application/employee-reports.ts'
import { EmployeePanel } from './contracts/employee.ts'
import { employeeExtraQueryHandlers } from './application/employee-extras.ts'
import { terminationCodeCommandHandlers, terminationCodeQueryHandlers } from './application/termination-code.ts'
import { EmploymentSequence, employmentCommandHandlers, employmentQueryHandlers } from './application/employment.ts'
import { employmentRefs } from './infrastructure/adapters/employment-refs.ts'
import { employmentPanelQueryHandlers } from './application/employment-panels.ts'
import { registerEmploymentPanels } from './infrastructure/adapters/employment-panels.ts'
import { employmentReportQueryHandlers } from './application/employment-reports.ts'
import { employmentExtraQueryHandlers } from './application/employment-extras.ts'
import { leaveTypeCommandHandlers, leaveTypeQueryHandlers } from './application/leave-type.ts'
import { leaveEntitlementCommandHandlers, leaveEntitlementQueryHandlers } from './application/leave-entitlement.ts'
import { leaveEntitlementRefs } from './infrastructure/adapters/leave-entitlement-refs.ts'
import { leaveEntitlementPanelQueryHandlers } from './application/leave-entitlement-panels.ts'
import { registerLeaveEntitlementPanels } from './infrastructure/adapters/leave-entitlement-panels.ts'
import { leaveEntitlementReportQueryHandlers } from './application/leave-entitlement-reports.ts'
import { LeaveRequestSequence, leaveRequestCommandHandlers, leaveRequestQueryHandlers } from './application/leave-request.ts'
import { leaveRequestRefs } from './infrastructure/adapters/leave-request-refs.ts'
import { leaveRequestLinkQueryHandlers } from './application/leave-request-links.ts'
import { leaveRequestLinks } from './infrastructure/adapters/leave-request-links.ts'
import { leaveRequestActions } from './infrastructure/adapters/leave-request-actions.ts'
import { leaveRequestEventCommandHandlers } from './application/leave-request-events.ts'
import { registerLeaveRequestEvents } from './infrastructure/adapters/leave-request-events.ts'
import { leaveRequestPanelQueryHandlers } from './application/leave-request-panels.ts'
import { registerLeaveRequestPanels } from './infrastructure/adapters/leave-request-panels.ts'
import { leaveRequestReportQueryHandlers } from './application/leave-request-reports.ts'
import { leaveRequestExtraQueryHandlers } from './application/leave-request-extras.ts'
import { holidayCommandHandlers, holidayQueryHandlers } from './application/holiday.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { overviewPageQueryHandler } from './infrastructure/adapters/overview-page.ts'
import { daily, dailyCommandHandler } from './application/daily.ts'
import { identityHandlers } from './application/identity.ts'
import { ANNUAL_RULES_PARAMETER } from './application/leave.ts'
import { peopleQueryHandlers } from './application/people-queries.ts'
import { DEFAULT_ANNUAL_RULES } from './domain/leave.ts'
import { EmployeeHiredV1, parseEmployeeHiredV1 } from './contracts/events/employee-hired.v1.ts'
import { EmployeeTerminatedV1, parseEmployeeTerminatedV1 } from './contracts/events/employee-terminated.v1.ts'
import { EmployeeUpdatedV1, parseEmployeeUpdatedV1 } from './contracts/events/employee-updated.v1.ts'
import { LeaveApprovedV1, parseLeaveApprovedV1 } from './contracts/events/leave-approved.v1.ts'
import { LeaveCancelledV1, parseLeaveCancelledV1 } from './contracts/events/leave-cancelled.v1.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin komutları aynı transaction'da çalışır; komut yolu boot'ta bağlanır.
    const commandsBus = () => {
      if (!commandBus) throw new Error('hr modülü henüz hazır değil')
      return commandBus
    }
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('hr modülü henüz hazır değil')
      return queryBus
    }
    const t = hrTables(ctx.data)
    registerPermissions(ctx.permissions)
    const identity = identityHandlers(t)
    const commands: unknown[] = [
      ...departmentCommandHandlers(t.departments, departmentRefs(t)),
      ...positionCommandHandlers(t.positions, positionRefs(t)),
      ...employeeCommandHandlers(t, employeeRefs(bus)),
      ...terminationCodeCommandHandlers(t.terminationCodes),
      ...employmentCommandHandlers(t, employmentRefs(t)),
      ...leaveTypeCommandHandlers(t.leaveTypes),
      ...leaveEntitlementCommandHandlers(t.leaveEntitlements, leaveEntitlementRefs(t)),
      ...leaveRequestCommandHandlers(t, leaveRequestRefs(t), leaveRequestActions(commandsBus)),
      ...leaveRequestEventCommandHandlers(t, leaveRequestActions(commandsBus)),
      ...holidayCommandHandlers(t.holidays),
      updateSettings(t.settings),
      ...identity.commands,
      dailyCommandHandler(t),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...departmentQueryHandlers(t.departments),
      ...positionQueryHandlers(t.positions),
      ...employeeQueryHandlers(t),
      ...employeeLinkQueryHandlers(employeeLinks(bus)),
      ...employeeReportQueryHandlers(t),
      ...employeeExtraQueryHandlers(t),
      ...terminationCodeQueryHandlers(t.terminationCodes),
      ...employmentQueryHandlers(t.employments),
      ...employmentPanelQueryHandlers(t.employments),
      ...employmentReportQueryHandlers(t.employments),
      ...employmentExtraQueryHandlers(t.employments),
      ...leaveTypeQueryHandlers(t.leaveTypes),
      ...leaveEntitlementQueryHandlers(t.leaveEntitlements),
      ...leaveEntitlementPanelQueryHandlers(t.leaveEntitlements),
      ...leaveEntitlementReportQueryHandlers(t.leaveEntitlements),
      ...leaveRequestQueryHandlers(t),
      ...leaveRequestLinkQueryHandlers(leaveRequestLinks(bus)),
      ...leaveRequestPanelQueryHandlers(t),
      ...leaveRequestReportQueryHandlers(t),
      ...leaveRequestExtraQueryHandlers(t),
      ...holidayQueryHandlers(t.holidays),
      getSettings(t.settings),
      overviewPageQueryHandler(bus),
      ...identity.queries,
      ...peopleQueryHandlers(t),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.sequences.define(EmployeeSequence)
    ctx.extensions.declare(EmployeePanel)
    ctx.customFields.target({ type: 'hr.employee', label: 'Personel' })
    ctx.sequences.define(EmploymentSequence)
    registerEmploymentPanels(ctx.extensions)
    ctx.customFields.target({ type: 'hr.employment', label: 'İstihdam dönemi' })
    registerLeaveEntitlementPanels(ctx.extensions)
    ctx.sequences.define(LeaveRequestSequence)
    registerLeaveRequestPanels(ctx.extensions)
    registerLeaveRequestEvents(ctx.events.subscribe)
    ctx.customFields.target({ type: 'hr.leave-request', label: 'İzin talebi' })
    // İş Kanunu md. 53'ün geçerli hâli; 18 yaş ve yer altı gibi sözleşmeyle artan süreler şirket bazında değişir.
    ctx.parameters.define({ key: ANNUAL_RULES_PARAMETER, type: 'json', label: 'Yıllık ücretli izin süreleri', defaults: [{ from: '1900-01-01', value: DEFAULT_ANNUAL_RULES }] })
    ctx.events.publish.register({ event: EmployeeHiredV1, validate: parseEmployeeHiredV1 })
    ctx.events.publish.register({ event: EmployeeUpdatedV1, validate: parseEmployeeUpdatedV1 })
    ctx.events.publish.register({ event: EmployeeTerminatedV1, validate: parseEmployeeTerminatedV1 })
    ctx.events.publish.register({ event: LeaveApprovedV1, validate: parseLeaveApprovedV1 })
    ctx.events.publish.register({ event: LeaveCancelledV1, validate: parseLeaveCancelledV1 })
    ctx.jobs.register(daily.job as never)
    ctx.jobs.schedule(daily.schedule(process.env.ATLAS_HR_DAILY_CRON || '0 6 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
    void t
  },
  boot(ctx) {
    commandBus = ctx.commands
    queryBus = ctx.queries
    ctx.logger.info('hr modülü hazır')
  },
})
