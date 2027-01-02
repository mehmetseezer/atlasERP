/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule } from '@atlas/sdk'
import { payrollTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, listUsers, updateSettings } from './application/settings.ts'
import { parameterCommandHandlers, parameterQueryHandlers } from './application/parameter.ts'
import { parameterExtraQueryHandlers } from './application/parameter-extras.ts'
import { itemCommandHandlers, itemQueryHandlers } from './application/item.ts'
import { incentiveCommandHandlers, incentiveQueryHandlers } from './application/incentive.ts'
import { incentiveExtraQueryHandlers } from './application/incentive-extras.ts'
import { ContractSequence, contractCommandHandlers, contractQueryHandlers } from './application/contract.ts'
import { contractRefs } from './infrastructure/adapters/contract-refs.ts'
import { contractLinkQueryHandlers } from './application/contract-links.ts'
import { contractLinks } from './infrastructure/adapters/contract-links.ts'
import { contractPanelQueryHandlers } from './application/contract-panels.ts'
import { registerContractPanels } from './infrastructure/adapters/contract-panels.ts'
import { contractReportQueryHandlers } from './application/contract-reports.ts'
import { contractExtraQueryHandlers } from './application/contract-extras.ts'
import { PeriodSequence, periodCommandHandlers, periodQueryHandlers } from './application/period.ts'
import { periodActions } from './infrastructure/adapters/period-actions.ts'
import { periodEventCommandHandlers } from './application/period-events.ts'
import { registerPeriodEvents } from './infrastructure/adapters/period-events.ts'
import { periodExtraQueryHandlers } from './application/period-extras.ts'
import { timesheetCommandHandlers, timesheetQueryHandlers } from './application/timesheet.ts'
import { timesheetRefs } from './infrastructure/adapters/timesheet-refs.ts'
import { timesheetLinkQueryHandlers } from './application/timesheet-links.ts'
import { timesheetLinks } from './infrastructure/adapters/timesheet-links.ts'
import { timesheetExtraQueryHandlers } from './application/timesheet-extras.ts'
import { adjustmentCommandHandlers, adjustmentQueryHandlers } from './application/adjustment.ts'
import { adjustmentRefs } from './infrastructure/adapters/adjustment-refs.ts'
import { adjustmentLinkQueryHandlers } from './application/adjustment-links.ts'
import { adjustmentLinks } from './infrastructure/adapters/adjustment-links.ts'
import { adjustmentReportQueryHandlers } from './application/adjustment-reports.ts'
import { adjustmentExtraQueryHandlers } from './application/adjustment-extras.ts'
import { advancePayments } from './application/advance-payments.ts'
import { AdvanceSequence, advanceCommandHandlers, advanceQueryHandlers } from './application/advance.ts'
import { advanceRefs } from './infrastructure/adapters/advance-refs.ts'
import { advanceLinkQueryHandlers } from './application/advance-links.ts'
import { advanceLinks } from './infrastructure/adapters/advance-links.ts'
import { advanceReportQueryHandlers } from './application/advance-reports.ts'
import { advanceExtraQueryHandlers } from './application/advance-extras.ts'
import { garnishmentCommandHandlers, garnishmentQueryHandlers } from './application/garnishment.ts'
import { garnishmentRefs } from './infrastructure/adapters/garnishment-refs.ts'
import { garnishmentLinkQueryHandlers } from './application/garnishment-links.ts'
import { garnishmentLinks } from './infrastructure/adapters/garnishment-links.ts'
import { garnishmentExtraQueryHandlers } from './application/garnishment-extras.ts'
import { TerminationSequence, terminationCommandHandlers, terminationQueryHandlers } from './application/termination.ts'
import { terminationRefs } from './infrastructure/adapters/termination-refs.ts'
import { terminationLinkQueryHandlers } from './application/termination-links.ts'
import { terminationLinks } from './infrastructure/adapters/termination-links.ts'
import { terminationExtraQueryHandlers } from './application/termination-extras.ts'
import { adjustmentRules, advanceRules, contractRules, garnishmentRules, parameterRules, periodRules, timesheetRules } from './application/record-rules.ts'
import { checkPeriodHandler, periodSteps } from './application/payroll-run.ts'
import { timesheetFillHandlers } from './application/timesheet-fill.ts'
import { openTerminationHandler, terminationSteps, terminationRules } from './application/termination-calc.ts'
import { prepareBankFileHandler, slipQueryHandlers } from './application/slip-queries.ts'
import { payrollReportHandler } from './application/payroll-reports.ts'
import { agendaHandler } from './application/agenda.ts'
import { simulateWageHandler } from './application/calculator.ts'
import { periodEntryHandlers } from './application/period-entries.ts'
import { periodJourneyHandler } from './application/period-journey.ts'
import { periodReviewHandler } from './application/period-review.ts'
import { recurringHandlers } from './application/recurring.ts'
import { payrollReminderHandler, payrollReminders } from './application/reminders.ts'
import { slipDeliveryHandlers } from './application/slip-delivery.ts'
import { wageBulkHandlers } from './application/wage-bulk.ts'
import { loadParameterPack } from './application/parameter-pack.ts'
import { parameterPack } from './infrastructure/parameter-pack.ts'
import { payrollServices, type Buses } from './infrastructure/adapters/services.ts'
import { registerPeopleEvents } from './infrastructure/adapters/people-events.ts'
import { PayrollPostedV1, parsePayrollPostedV1 } from './contracts/events/payroll-posted.v1.ts'
import { PayrollReversedV1, parsePayrollReversedV1 } from './contracts/events/payroll-reversed.v1.ts'
import { CanPostPayrollOnDate, PayrollPeriodPanel, SeveranceProvisionPanel, TerminationPanel } from './contracts/extensions.ts'
import { PeriodSteps } from './contracts/monthly-work.ts'
import { TerminationCalculatedV1, parseTerminationCalculatedV1 } from './contracts/events/termination-calculated.v1.ts'
import { TerminationReversedV1, parseTerminationReversedV1 } from './contracts/events/termination-reversed.v1.ts'
import { SEVERANCE_PROVISION, SeveranceProvisionSequence, severanceProvisionCommandHandlers, severanceProvisionQueryHandlers } from './application/severance-provision.ts'
import { RETRO_RUN, RetroRunSequence, retroRunCommandHandlers, retroRunQueryHandlers } from './application/retro-run.ts'
import { SeveranceProvisionPostedV1, parseSeveranceProvisionPostedV1 } from './contracts/events/severance-provision-posted.v1.ts'
import { SeveranceProvisionReversedV1, parseSeveranceProvisionReversedV1 } from './contracts/events/severance-provision-reversed.v1.ts'
import { registerEmploymentSteps } from './infrastructure/adapters/employment-steps.ts'
import { terminationReleaseHandler } from './application/termination-release.ts'
// atlas:imports

let buses: Buses | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin komutları aynı transaction'da çalışır; komut yolu boot'ta bağlanır.
    const commandsBus = () => ready().commands
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => ready().queries
    const ready = () => {
      if (!buses) throw new Error('payroll modülü henüz hazır değil')
      return buses
    }
    const t = payrollTables(ctx.data)
    const deps = { t, s: payrollServices(ready) }
    const steps = periodSteps(deps)
    const monthly = [recurringHandlers(deps), periodEntryHandlers(deps, commandsBus), wageBulkHandlers(deps, commandsBus), slipDeliveryHandlers(deps)]
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...parameterCommandHandlers(t.parameters, parameterRules(t)),
      ...itemCommandHandlers(t.items),
      ...incentiveCommandHandlers(t.incentives),
      ...contractCommandHandlers(t.contracts, contractRefs(t, bus), contractRules(t)),
      ...periodCommandHandlers(t.periods, periodActions(commandsBus), periodRules(t), steps),
      ...periodEventCommandHandlers(t.periods, periodActions(commandsBus), steps),
      ...timesheetCommandHandlers(t.timesheets, timesheetRefs(t, bus), timesheetRules(t)),
      ...adjustmentCommandHandlers(t.adjustments, adjustmentRefs(t, bus), adjustmentRules(t)),
      ...advanceCommandHandlers(t.advances, advanceRefs(bus), advanceRules(t), advancePayments(deps)),
      ...garnishmentCommandHandlers(t.garnishments, garnishmentRefs(bus), garnishmentRules(t)),
      ...terminationCommandHandlers(t.terminations, terminationRefs(bus), terminationRules(deps), terminationSteps(deps)),
      ...timesheetFillHandlers(deps),
      openTerminationHandler(deps),
      prepareBankFileHandler(deps),
      loadParameterPack(t, parameterPack),
      ...severanceProvisionCommandHandlers(deps),
      ...retroRunCommandHandlers(deps),
      ...monthly.flatMap((x): unknown[] => x.commands),
      payrollReminderHandler(deps),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
      listUsers(deps.s.users),
      ...parameterQueryHandlers(t.parameters),
      ...parameterExtraQueryHandlers(t.parameters),
      ...itemQueryHandlers(t.items),
      ...incentiveQueryHandlers(t.incentives),
      ...incentiveExtraQueryHandlers(t.incentives),
      ...contractQueryHandlers(t.contracts),
      ...contractLinkQueryHandlers(contractLinks(bus)),
      ...contractPanelQueryHandlers(t.contracts),
      ...contractReportQueryHandlers(t.contracts),
      ...contractExtraQueryHandlers(t.contracts),
      ...periodQueryHandlers(t.periods),
      ...periodExtraQueryHandlers(t.periods),
      ...timesheetQueryHandlers(t.timesheets),
      ...timesheetLinkQueryHandlers(timesheetLinks(bus)),
      ...timesheetExtraQueryHandlers(t.timesheets),
      ...adjustmentQueryHandlers(t.adjustments),
      ...adjustmentLinkQueryHandlers(adjustmentLinks(bus)),
      ...adjustmentReportQueryHandlers(t.adjustments),
      ...adjustmentExtraQueryHandlers(t.adjustments),
      ...advanceQueryHandlers(t.advances),
      ...advanceLinkQueryHandlers(advanceLinks(bus)),
      ...advanceReportQueryHandlers(t.advances),
      ...advanceExtraQueryHandlers(t.advances),
      ...garnishmentQueryHandlers(t.garnishments),
      ...garnishmentLinkQueryHandlers(garnishmentLinks(bus)),
      ...garnishmentExtraQueryHandlers(t.garnishments),
      ...terminationQueryHandlers(t.terminations),
      ...terminationLinkQueryHandlers(terminationLinks(bus)),
      ...terminationExtraQueryHandlers(t.terminations),
      ...slipQueryHandlers(deps),
      checkPeriodHandler(deps),
      payrollReportHandler(deps),
      agendaHandler(deps),
      periodJourneyHandler(deps),
      periodReviewHandler(deps),
      simulateWageHandler(deps),
      ...monthly.flatMap((x): unknown[] => x.queries),
      ...severanceProvisionQueryHandlers(deps),
      ...retroRunQueryHandlers(deps),
      terminationReleaseHandler(deps),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.sequences.define(ContractSequence)
    registerContractPanels(ctx.extensions)
    registerEmploymentSteps(ctx.extensions)
    ctx.extensions.declare(CanPostPayrollOnDate)
    ctx.extensions.declare(PeriodSteps)
    ctx.extensions.declare(PayrollPeriodPanel)
    ctx.extensions.declare(TerminationPanel)
    ctx.extensions.declare(SeveranceProvisionPanel)
    ctx.customFields.target({ type: 'payroll.contract', label: 'Ücret tanımı' })
    ctx.sequences.define(PeriodSequence)
    registerPeriodEvents(ctx.events.subscribe)
    registerPeopleEvents(ctx.events.subscribe)
    ctx.events.publish.register({ event: PayrollPostedV1, validate: parsePayrollPostedV1 })
    ctx.events.publish.register({ event: PayrollReversedV1, validate: parsePayrollReversedV1 })
    ctx.events.publish.register({ event: TerminationCalculatedV1, validate: parseTerminationCalculatedV1 })
    ctx.events.publish.register({ event: TerminationReversedV1, validate: parseTerminationReversedV1 })
    ctx.sequences.define(AdvanceSequence)
    ctx.sequences.define(TerminationSequence)
    ctx.events.publish.register({ event: SeveranceProvisionPostedV1, validate: parseSeveranceProvisionPostedV1 })
    ctx.events.publish.register({ event: SeveranceProvisionReversedV1, validate: parseSeveranceProvisionReversedV1 })
    ctx.sequences.define(SeveranceProvisionSequence)
    ctx.sequences.define(RetroRunSequence)
    ctx.customFields.target({ type: SEVERANCE_PROVISION, label: 'Kıdem karşılığı' })
    ctx.customFields.target({ type: RETRO_RUN, label: 'Fark bordrosu' })
    ctx.jobs.register(payrollReminders.job as never)
    ctx.jobs.schedule(payrollReminders.schedule(process.env.ATLAS_PAYROLL_REMINDERS_CRON || '0 8 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    buses = { queries: ctx.queries, commands: ctx.commands, ready: (id) => ctx.isModuleAvailable(id) }
    ctx.logger.info('payroll modülü hazır')
  },
})
