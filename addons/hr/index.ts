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
import { AssetIssueSequence, assetIssueCommandHandlers, assetIssueQueryHandlers } from './application/asset-issue.ts'
import { assetIssueRefs } from './infrastructure/adapters/asset-issue-refs.ts'
import { assetIssueLinkQueryHandlers } from './application/asset-issue-links.ts'
import { assetIssueLinks } from './infrastructure/adapters/asset-issue-links.ts'
import { assetIssuePanelQueryHandlers } from './application/asset-issue-panels.ts'
import { registerAssetIssuePanels } from './infrastructure/adapters/asset-issue-panels.ts'
import { assetIssueReportQueryHandlers } from './application/asset-issue-reports.ts'
import { assetIssueReminderCommandHandlers, assetIssueReminders } from './application/asset-issue-reminders.ts'
import { assetIssueExtraQueryHandlers } from './application/asset-issue-extras.ts'
import { documentTypeCommandHandlers, documentTypeQueryHandlers } from './application/document-type.ts'
import { DocumentTypePanel } from './contracts/document-type.ts'
import { documentRequirementCommandHandlers, documentRequirementQueryHandlers } from './application/document-requirement.ts'
import { documentRequirementRefs } from './infrastructure/adapters/document-requirement-refs.ts'
import { documentRequirementPanelQueryHandlers } from './application/document-requirement-panels.ts'
import { registerDocumentRequirementPanels } from './infrastructure/adapters/document-requirement-panels.ts'
import { EmployeeDocumentSequence, employeeDocumentCommandHandlers, employeeDocumentQueryHandlers } from './application/employee-document.ts'
import { employeeDocumentRefs } from './infrastructure/adapters/employee-document-refs.ts'
import { employeeDocumentLinkQueryHandlers } from './application/employee-document-links.ts'
import { employeeDocumentLinks } from './infrastructure/adapters/employee-document-links.ts'
import { employeeDocumentPanelQueryHandlers } from './application/employee-document-panels.ts'
import { registerEmployeeDocumentPanels } from './infrastructure/adapters/employee-document-panels.ts'
import { employeeDocumentReportQueryHandlers } from './application/employee-document-reports.ts'
import { employeeDocumentReminderCommandHandlers, employeeDocumentReminders } from './application/employee-document-reminders.ts'
import { employeeDocumentExtraQueryHandlers } from './application/employee-document-extras.ts'
import { shiftCommandHandlers, shiftQueryHandlers } from './application/shift.ts'
import { shiftAssignmentCommandHandlers, shiftAssignmentQueryHandlers } from './application/shift-assignment.ts'
import { shiftAssignmentRefs } from './infrastructure/adapters/shift-assignment-refs.ts'
import { shiftAssignmentLinkQueryHandlers } from './application/shift-assignment-links.ts'
import { shiftAssignmentLinks } from './infrastructure/adapters/shift-assignment-links.ts'
import { shiftAssignmentPanelQueryHandlers } from './application/shift-assignment-panels.ts'
import { registerShiftAssignmentPanels } from './infrastructure/adapters/shift-assignment-panels.ts'
import { shiftAssignmentReportQueryHandlers } from './application/shift-assignment-reports.ts'
import { shiftAssignmentExtraQueryHandlers } from './application/shift-assignment-extras.ts'
import { expenseCategoryCommandHandlers, expenseCategoryQueryHandlers } from './application/expense-category.ts'
import { ExpenseSequence, expenseCommandHandlers, expenseQueryHandlers } from './application/expense.ts'
import { expenseRefs } from './infrastructure/adapters/expense-refs.ts'
import { expenseLineRefs } from './infrastructure/adapters/expense-line-refs.ts'
import { expenseLinkQueryHandlers } from './application/expense-links.ts'
import { expenseLinks } from './infrastructure/adapters/expense-links.ts'
import { expenseActions } from './infrastructure/adapters/expense-actions.ts'
import { expenseEventCommandHandlers } from './application/expense-events.ts'
import { registerExpenseEvents } from './infrastructure/adapters/expense-events.ts'
import { expensePanelQueryHandlers } from './application/expense-panels.ts'
import { registerExpensePanels } from './infrastructure/adapters/expense-panels.ts'
import { expenseReportQueryHandlers } from './application/expense-reports.ts'
import { expenseExtraQueryHandlers } from './application/expense-extras.ts'
import { expenseCheckHandler } from './application/expense-rules.ts'
import { expensePaymentHandlers } from './application/expense-payment.ts'
import { registerExpensePayments } from './infrastructure/adapters/finance.ts'
import { selfServiceHandlers } from './application/self-service.ts'
import { staffQueryHandlers } from './application/staff-queries.ts'
import { ExpenseApprovedV1, parseExpenseApprovedV1 } from './contracts/events/expense-approved.v1.ts'
import { ExpenseCancelledV1, parseExpenseCancelledV1 } from './contracts/events/expense-cancelled.v1.ts'
import { handoverSource } from './infrastructure/adapters/handover.ts'
import { EmploymentSteps } from './contracts/daily-work.ts'
import { agendaHandler } from './application/agenda.ts'
import { bulkLeaveHandlers } from './application/bulk-leave.ts'
import { hireHandler } from './application/hiring.ts'
import { NOTICE_RULES_PARAMETER, journeyQueryHandlers } from './application/journey.ts'
import { peopleImportHandlers } from './application/people-import.ts'
import { printoutQueryHandlers } from './application/printouts.ts'
import { hrReminderHandler, hrReminders } from './application/reminders.ts'
import { sgkFilingHandlers } from './application/sgk-filings.ts'
import { DEFAULT_NOTICE_RULES } from './domain/sgk.ts'
import { accountSource } from './infrastructure/adapters/accounts.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined
let financeReady: (() => boolean) | undefined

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
    const selfService = selfServiceHandlers(t)
    const filings = sgkFilingHandlers(t)
    const bulkLeave = bulkLeaveHandlers(t)
    const peopleImport = peopleImportHandlers(t, commandsBus)
    const accounts = accountSource(bus)
    const financePays = () => financeReady?.() ?? false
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
      ...assetIssueCommandHandlers(t, t.assetIssues, assetIssueRefs(t, bus)),
      ...assetIssueReminderCommandHandlers(t.assetIssues),
      ...documentTypeCommandHandlers(t.documentTypes),
      ...documentRequirementCommandHandlers(t.documentRequirements, documentRequirementRefs(t)),
      ...employeeDocumentCommandHandlers(t, t.employeeDocuments, employeeDocumentRefs(t, bus)),
      ...employeeDocumentReminderCommandHandlers(t.employeeDocuments),
      ...shiftCommandHandlers(t.shifts),
      ...shiftAssignmentCommandHandlers(t, t.shiftAssignments, shiftAssignmentRefs(t, bus)),
      ...expenseCategoryCommandHandlers(t.expenseCategories),
      ...expenseCommandHandlers(t, t.expenses, t.expenseLines, expenseRefs(t), expenseLineRefs(t), expenseActions(commandsBus, financePays)),
      ...expenseEventCommandHandlers(t, t.expenses, t.expenseLines, expenseActions(commandsBus, financePays)),
      ...expensePaymentHandlers(t),
      ...selfService.commands,
      ...filings.commands,
      ...bulkLeave.commands,
      ...peopleImport.commands,
      hireHandler(commandsBus),
      hrReminderHandler(t),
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
      ...assetIssueQueryHandlers(t, t.assetIssues),
      ...assetIssueLinkQueryHandlers(assetIssueLinks(bus)),
      ...assetIssuePanelQueryHandlers(t, t.assetIssues),
      ...assetIssueReportQueryHandlers(t, t.assetIssues),
      ...assetIssueExtraQueryHandlers(t, t.assetIssues),
      ...documentTypeQueryHandlers(t.documentTypes),
      ...documentRequirementQueryHandlers(t.documentRequirements),
      ...documentRequirementPanelQueryHandlers(t.documentRequirements),
      ...employeeDocumentQueryHandlers(t, t.employeeDocuments),
      ...employeeDocumentLinkQueryHandlers(employeeDocumentLinks(bus)),
      ...employeeDocumentPanelQueryHandlers(t, t.employeeDocuments),
      ...employeeDocumentReportQueryHandlers(t, t.employeeDocuments),
      ...employeeDocumentExtraQueryHandlers(t, t.employeeDocuments),
      ...shiftQueryHandlers(t.shifts),
      ...shiftAssignmentQueryHandlers(t, t.shiftAssignments),
      ...shiftAssignmentLinkQueryHandlers(shiftAssignmentLinks(bus)),
      ...shiftAssignmentPanelQueryHandlers(t, t.shiftAssignments),
      ...shiftAssignmentReportQueryHandlers(t, t.shiftAssignments),
      ...shiftAssignmentExtraQueryHandlers(t, t.shiftAssignments),
      ...expenseCategoryQueryHandlers(t.expenseCategories),
      ...expenseQueryHandlers(t, t.expenses, t.expenseLines),
      ...expenseLinkQueryHandlers(expenseLinks(bus)),
      ...expensePanelQueryHandlers(t, t.expenses, t.expenseLines),
      ...expenseReportQueryHandlers(t, t.expenses, t.expenseLines),
      ...expenseExtraQueryHandlers(t, t.expenses),
      expenseCheckHandler(t, financePays),
      ...staffQueryHandlers(t, handoverSource(bus)),
      ...selfService.queries,
      ...filings.queries,
      ...bulkLeave.queries,
      ...peopleImport.queries,
      agendaHandler(t, accounts),
      ...journeyQueryHandlers(t, accounts),
      ...printoutQueryHandlers(t, handoverSource(bus)),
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
    ctx.sequences.define(AssetIssueSequence)
    registerAssetIssuePanels(ctx.extensions)
    ctx.customFields.target({ type: 'hr.asset-issue', label: 'Zimmet' })
    ctx.jobs.register(assetIssueReminders.job as never)
    ctx.jobs.schedule(assetIssueReminders.schedule(process.env.ATLAS_HR_ASSET_ISSUE_REMINDERS_CRON || '0 8 * * *'))
    ctx.extensions.declare(DocumentTypePanel)
    registerDocumentRequirementPanels(ctx.extensions)
    ctx.sequences.define(EmployeeDocumentSequence)
    registerEmployeeDocumentPanels(ctx.extensions)
    ctx.customFields.target({ type: 'hr.employee-document', label: 'Personel belgesi' })
    ctx.jobs.register(employeeDocumentReminders.job as never)
    ctx.jobs.schedule(employeeDocumentReminders.schedule(process.env.ATLAS_HR_EMPLOYEE_DOCUMENT_REMINDERS_CRON || '0 8 * * *'))
    registerShiftAssignmentPanels(ctx.extensions)
    ctx.sequences.define(ExpenseSequence)
    registerExpensePanels(ctx.extensions)
    registerExpenseEvents(ctx.events.subscribe)
    ctx.customFields.target({ type: 'hr.expense', label: 'Masraf talebi' })
    registerExpensePayments(ctx.events.subscribe, financePays)
    ctx.events.publish.register({ event: ExpenseApprovedV1, validate: parseExpenseApprovedV1 })
    ctx.events.publish.register({ event: ExpenseCancelledV1, validate: parseExpenseCancelledV1 })
    ctx.extensions.declare(EmploymentSteps)
    ctx.parameters.define({ key: NOTICE_RULES_PARAMETER, type: 'json', label: 'İhbar süreleri (çıkış planı)', defaults: [{ from: '1900-01-01', value: DEFAULT_NOTICE_RULES }] })
    ctx.jobs.register(hrReminders.job as never)
    ctx.jobs.schedule(hrReminders.schedule(process.env.ATLAS_HR_REMINDERS_CRON || '0 8 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
    void t
  },
  boot(ctx) {
    commandBus = ctx.commands
    queryBus = ctx.queries
    financeReady = () => ctx.isModuleAvailable('finance')
    ctx.logger.info('hr modülü hazır')
  },
})
