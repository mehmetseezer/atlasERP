/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { payrollTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, updateSettings } from './application/settings.ts'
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
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin komutları aynı transaction'da çalışır; komut yolu boot'ta bağlanır.
    const commandsBus = () => {
      if (!commandBus) throw new Error('payroll modülü henüz hazır değil')
      return commandBus
    }
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('payroll modülü henüz hazır değil')
      return queryBus
    }
    const t = payrollTables(ctx.data)
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...parameterCommandHandlers(t.parameters),
      ...itemCommandHandlers(t.items),
      ...incentiveCommandHandlers(t.incentives),
      ...contractCommandHandlers(t.contracts, contractRefs(t, bus)),
      ...periodCommandHandlers(t.periods, periodActions(commandsBus)),
      ...periodEventCommandHandlers(t.periods, periodActions(commandsBus)),
      ...timesheetCommandHandlers(t.timesheets, timesheetRefs(t, bus)),
      ...adjustmentCommandHandlers(t.adjustments, adjustmentRefs(t, bus)),
      ...advanceCommandHandlers(t.advances, advanceRefs(bus)),
      ...garnishmentCommandHandlers(t.garnishments, garnishmentRefs(bus)),
      ...terminationCommandHandlers(t.terminations, terminationRefs(bus)),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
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
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.sequences.define(ContractSequence)
    registerContractPanels(ctx.extensions)
    ctx.customFields.target({ type: 'payroll.contract', label: 'Ücret tanımı' })
    ctx.sequences.define(PeriodSequence)
    registerPeriodEvents(ctx.events.subscribe)
    ctx.sequences.define(AdvanceSequence)
    ctx.sequences.define(TerminationSequence)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    void t
  },
  boot(ctx) {
    commandBus = ctx.commands
    queryBus = ctx.queries
    ctx.logger.info('payroll modülü hazır')
  },
})
