/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { manufacturingTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { workcenterCommandHandlers, workcenterQueryHandlers } from './application/workcenter.ts'
import { workcenterRefs } from './infrastructure/adapters/workcenter-refs.ts'
import { workcenterLinkQueryHandlers } from './application/workcenter-links.ts'
import { workcenterLinks } from './infrastructure/adapters/workcenter-links.ts'
import { workcenterReportQueryHandlers } from './application/workcenter-reports.ts'
import { WorkcenterPanel } from './contracts/workcenter.ts'
import { WorkcenterDownV1, parseWorkcenterDownV1 } from './contracts/events/workcenter-down.v1.ts'
import { WorkcenterUpV1, parseWorkcenterUpV1 } from './contracts/events/workcenter-up.v1.ts'
import { workcenterExtraQueryHandlers } from './application/workcenter-extras.ts'
import { routingCommandHandlers, routingQueryHandlers } from './application/routing.ts'
import { routingLineRefs } from './infrastructure/adapters/routing-line-refs.ts'
import { routingLinkQueryHandlers } from './application/routing-links.ts'
import { routingLinks } from './infrastructure/adapters/routing-links.ts'
import { routingReportQueryHandlers } from './application/routing-reports.ts'
import { bomCommandHandlers, bomQueryHandlers } from './application/bom.ts'
import { bomRefs } from './infrastructure/adapters/bom-refs.ts'
import { bomLineRefs } from './infrastructure/adapters/bom-line-refs.ts'
import { bomLinkQueryHandlers } from './application/bom-links.ts'
import { bomLinks } from './infrastructure/adapters/bom-links.ts'
import { bomReportQueryHandlers } from './application/bom-reports.ts'
import { bomExtraQueryHandlers } from './application/bom-extras.ts'
import { WorkOrderSequence, workOrderCommandHandlers, workOrderQueryHandlers } from './application/work-order.ts'
import { workOrderRefs } from './infrastructure/adapters/work-order-refs.ts'
import { workOrderLinkQueryHandlers } from './application/work-order-links.ts'
import { workOrderLinks } from './infrastructure/adapters/work-order-links.ts'
import { workOrderReportQueryHandlers } from './application/work-order-reports.ts'
import { WorkOrderPanel } from './contracts/work-order.ts'
import { WorkOrderReleasedV1, parseWorkOrderReleasedV1 } from './contracts/events/work-order-released.v1.ts'
import { WorkOrderDoneV1, parseWorkOrderDoneV1 } from './contracts/events/work-order-done.v1.ts'
import { workOrderExtraQueryHandlers } from './application/work-order-extras.ts'
import { OperationDoneV1, parseOperationDoneV1 } from './contracts/events/operation-done.v1.ts'
import { explodeQueryHandlers } from './application/explode.ts'
import { makeToOrderCommandHandlers } from './application/make-to-order.ts'
import { productionQueryHandlers } from './application/production-queries.ts'
import { shopfloorCommandHandlers } from './application/shopfloor.ts'
import { subcontractCommandHandlers, subcontractQueryHandlers } from './application/subcontract.ts'
import { partners, registerPartnerChecks } from './infrastructure/adapters/partners.ts'
import { shopfloorQueryHandlers } from './application/shopfloor-queries.ts'
import { registerEvents } from './infrastructure/adapters/events.ts'
import { calendar } from './infrastructure/adapters/calendar.ts'
import { planningBoardCommandHandlers, planningBoardQueryHandlers } from './application/planning-board.ts'
import { products } from './infrastructure/adapters/products.ts'
import { stock } from './infrastructure/adapters/stock.ts'
import { planningRuleCommandHandlers, planningRuleQueryHandlers } from './application/planning-rule.ts'
import { planningRuleRefs } from './infrastructure/adapters/planning-rule-refs.ts'
import { planningRuleLinkQueryHandlers } from './application/planning-rule-links.ts'
import { planningRuleLinks } from './infrastructure/adapters/planning-rule-links.ts'
import { planningRuleReportQueryHandlers } from './application/planning-rule-reports.ts'
import { forecastCommandHandlers, forecastQueryHandlers } from './application/forecast.ts'
import { forecastRefs } from './infrastructure/adapters/forecast-refs.ts'
import { forecastLinkQueryHandlers } from './application/forecast-links.ts'
import { forecastLinks } from './infrastructure/adapters/forecast-links.ts'
import { forecastReportQueryHandlers } from './application/forecast-reports.ts'
import { MrpRunSequence, mrpJobs, mrpRunCommandHandlers } from './application/mrp.ts'
import { mrpSuggestionCommandHandlers } from './application/mrp-suggestions.ts'
import { mrpQueryHandlers } from './application/mrp-queries.ts'
import { oeeQueryHandlers } from './application/oee.ts'
import { operatorCommandHandlers, operatorQueryHandlers } from './application/operator.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('manufacturing modülü henüz hazır değil')
      return queryBus
    }
    const t = manufacturingTables(ctx.data)
    const commandsOf = () => {
      if (!commandBus) throw new Error('manufacturing modülü henüz hazır değil')
      return commandBus
    }
    const deps = { t, products: products(bus), stock: stock(bus, commandsOf), calendar: calendar(bus, (id) => available?.(id) ?? false), partners: partners(bus) }
    registerPermissions(ctx.permissions)
    registerPartnerChecks(ctx.extensions, t)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...workcenterCommandHandlers(t.workcenters, workcenterRefs(bus), deps),
      ...routingCommandHandlers(t.routings, t.routingLines, routingLineRefs(t, bus)),
      ...bomCommandHandlers(t.boms, t.bomLines, bomRefs(t, bus), bomLineRefs(bus), deps),
      ...workOrderCommandHandlers(t.workOrders, workOrderRefs(t, bus), deps),
      ...shopfloorCommandHandlers(deps),
      ...planningBoardCommandHandlers(deps),
      ...subcontractCommandHandlers(deps),
      ...makeToOrderCommandHandlers(deps),
      ...planningRuleCommandHandlers(t.planningRules, planningRuleRefs(bus)),
      ...forecastCommandHandlers(t.forecasts, t.forecastLines, forecastRefs(bus)),
      ...mrpRunCommandHandlers(deps),
      ...mrpSuggestionCommandHandlers(deps),
      ...operatorCommandHandlers(t.operators),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
      ...workcenterQueryHandlers(t.workcenters),
      ...workcenterLinkQueryHandlers(workcenterLinks(bus)),
      ...workcenterReportQueryHandlers(t.workcenters),
      ...workcenterExtraQueryHandlers(t.workcenters),
      ...routingQueryHandlers(t.routings, t.routingLines),
      ...routingLinkQueryHandlers(routingLinks(bus)),
      ...routingReportQueryHandlers(t.routings),
      ...bomQueryHandlers(t.boms, t.bomLines),
      ...bomLinkQueryHandlers(bomLinks(bus)),
      ...bomReportQueryHandlers(t.boms),
      ...bomExtraQueryHandlers(t.boms),
      ...workOrderQueryHandlers(t.workOrders),
      ...workOrderLinkQueryHandlers(workOrderLinks(bus)),
      ...workOrderReportQueryHandlers(t.workOrders),
      ...workOrderExtraQueryHandlers(t.workOrders),
      ...explodeQueryHandlers(deps),
      ...productionQueryHandlers(deps),
      ...planningBoardQueryHandlers(deps),
      ...shopfloorQueryHandlers(deps),
      ...subcontractQueryHandlers(deps),
      ...planningRuleQueryHandlers(t.planningRules),
      ...planningRuleLinkQueryHandlers(planningRuleLinks(bus)),
      ...planningRuleReportQueryHandlers(t.planningRules),
      ...forecastQueryHandlers(t.forecasts, t.forecastLines),
      ...forecastLinkQueryHandlers(forecastLinks(bus)),
      ...forecastReportQueryHandlers(t.forecasts),
      ...mrpQueryHandlers(deps),
      ...operatorQueryHandlers(t.operators),
      ...oeeQueryHandlers(deps),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.extensions.declare(WorkcenterPanel)
    ctx.events.publish.register({ event: WorkcenterDownV1, validate: parseWorkcenterDownV1 })
    ctx.events.publish.register({ event: WorkcenterUpV1, validate: parseWorkcenterUpV1 })
    ctx.customFields.target({ type: 'manufacturing.workcenter', label: 'İş merkezi' })
    ctx.customFields.target({ type: 'manufacturing.bom', label: 'Ürün reçetesi' })
    ctx.sequences.define(WorkOrderSequence)
    ctx.extensions.declare(WorkOrderPanel)
    ctx.events.publish.register({ event: WorkOrderReleasedV1, validate: parseWorkOrderReleasedV1 })
    ctx.events.publish.register({ event: WorkOrderDoneV1, validate: parseWorkOrderDoneV1 })
    ctx.customFields.target({ type: 'manufacturing.work-order', label: 'İş emri' })
    ctx.events.publish.register({ event: OperationDoneV1, validate: parseOperationDoneV1 })
    ctx.sequences.define(MrpRunSequence)
    // Gece planlaması 02:00'de (ATLAS_MRP_CRON ile değişir); şirket ayarında açılmadıysa çalışmaz.
    const nightly = mrpJobs(process.env.ATLAS_MRP_CRON || '0 2 * * *')
    ctx.jobs.register(nightly.job as never)
    ctx.jobs.schedule(nightly.schedule)
    registerEvents(ctx.events.subscribe)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queryBus = ctx.queries
    commandBus = ctx.commands
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('manufacturing modülü hazır')
  },
})
