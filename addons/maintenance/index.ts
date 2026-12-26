/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule } from '@atlas/sdk'
import { maintenanceTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, hasVerifyStep, updateSettings } from './application/settings.ts'
import { equipmentTypeCommandHandlers, equipmentTypeQueryHandlers } from './application/equipment-type.ts'
import { failureCodeCommandHandlers, failureCodeQueryHandlers } from './application/failure-code.ts'
import { teamCommandHandlers, teamQueryHandlers } from './application/team.ts'
import { teamRefs } from './infrastructure/adapters/team-refs.ts'
import { teamLineRefs } from './infrastructure/adapters/team-line-refs.ts'
import { teamLinkQueryHandlers } from './application/team-links.ts'
import { teamLinks } from './infrastructure/adapters/team-links.ts'
import { checklistCommandHandlers, checklistQueryHandlers } from './application/checklist.ts'
import { equipmentCommandHandlers, equipmentQueryHandlers } from './application/equipment.ts'
import { equipmentRefs } from './infrastructure/adapters/equipment-refs.ts'
import { equipmentReportQueryHandlers } from './application/equipment-reports.ts'
import { EquipmentPanel } from './contracts/equipment.ts'
import { EquipmentDownV1, parseEquipmentDownV1 } from './contracts/events/equipment-down.v1.ts'
import { EquipmentUpV1, parseEquipmentUpV1 } from './contracts/events/equipment-up.v1.ts'
import { equipmentExtraQueryHandlers } from './application/equipment-extras.ts'
import { meterCommandHandlers, meterQueryHandlers } from './application/meter.ts'
import { meterRefs } from './infrastructure/adapters/meter-refs.ts'
import { meterPanelQueryHandlers } from './application/meter-panels.ts'
import { registerMeterPanels } from './infrastructure/adapters/meter-panels.ts'
import { meterReportQueryHandlers } from './application/meter-reports.ts'
import { MeterPanel } from './contracts/meter.ts'
import { meterReadingCommandHandlers, meterReadingQueryHandlers } from './application/meter-reading.ts'
import { meterReadingRefs } from './infrastructure/adapters/meter-reading-refs.ts'
import { meterReadingPanelQueryHandlers } from './application/meter-reading-panels.ts'
import { registerMeterReadingPanels } from './infrastructure/adapters/meter-reading-panels.ts'
import { meterReadingReportQueryHandlers } from './application/meter-reading-reports.ts'
import { planCommandHandlers, planQueryHandlers } from './application/plan.ts'
import { planRefs } from './infrastructure/adapters/plan-refs.ts'
import { planLinkQueryHandlers } from './application/plan-links.ts'
import { planLinks } from './infrastructure/adapters/plan-links.ts'
import { planPanelQueryHandlers } from './application/plan-panels.ts'
import { registerPlanPanels } from './infrastructure/adapters/plan-panels.ts'
import { planReportQueryHandlers } from './application/plan-reports.ts'
import { PlanPanel } from './contracts/plan.ts'
import { planExtraQueryHandlers } from './application/plan-extras.ts'
import { WorkOrderSequence } from './application/work-order-row.ts'
import { workOrderCommandHandlers, workOrderQueryHandlers } from './application/work-order.ts'
import { workOrderRefs } from './infrastructure/adapters/work-order-refs.ts'
import { workOrderLinkQueryHandlers } from './application/work-order-links.ts'
import { workOrderLinks } from './infrastructure/adapters/work-order-links.ts'
import { workOrderPanelQueryHandlers } from './application/work-order-panels.ts'
import { registerWorkOrderPanels } from './infrastructure/adapters/work-order-panels.ts'
import { workOrderReportQueryHandlers } from './application/work-order-reports.ts'
import { WorkOrderPanel } from './contracts/work-order.ts'
import { WorkorderDoneV1, parseWorkorderDoneV1 } from './contracts/events/workorder-done.v1.ts'
import { workOrderExtraQueryHandlers } from './application/work-order-extras.ts'
import { RequestSequence, requestCommandHandlers, requestQueryHandlers } from './application/request.ts'
import { requestRefs } from './infrastructure/adapters/request-refs.ts'
import { requestLinkQueryHandlers } from './application/request-links.ts'
import { requestLinks } from './infrastructure/adapters/request-links.ts'
import { requestPanelQueryHandlers } from './application/request-panels.ts'
import { registerRequestPanels } from './infrastructure/adapters/request-panels.ts'
import { requestReportQueryHandlers } from './application/request-reports.ts'
import { requestExtraQueryHandlers } from './application/request-extras.ts'
import { executionCommandHandlers, executionQueryHandlers } from './application/work-order-execution.ts'
import { planJob, planRunHandler } from './application/planning.ts'
import { performanceQueryHandlers } from './application/performance.ts'
import { workcenterPanelQueryHandlers } from './application/workcenter-panel.ts'
import { workcenterCommandHandlers } from './application/workcenter-sync.ts'
import { maintenanceServices, type Buses } from './infrastructure/adapters/services.ts'
import { registerWorkcenterEvents } from './infrastructure/adapters/workcenter-events.ts'
import { registerWorkcenterPanel } from './infrastructure/adapters/workcenter-panel.ts'
// atlas:imports

let buses: Buses | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => ready().queries
    const ready = () => {
      if (!buses) throw new Error('maintenance modülü henüz hazır değil')
      return buses
    }
    const t = maintenanceTables(ctx.data)
    const deps = { t, s: maintenanceServices(ready) }
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...equipmentTypeCommandHandlers(t.equipmentTypes),
      ...failureCodeCommandHandlers(t.failureCodes),
      ...teamCommandHandlers(t.teams, t.teamLines, teamRefs(bus), teamLineRefs(bus)),
      ...checklistCommandHandlers(t.checklists, t.checklistLines),
      ...equipmentCommandHandlers(deps, equipmentRefs(t, deps.s)),
      ...meterCommandHandlers(t.meters, meterRefs(t)),
      ...meterReadingCommandHandlers(deps, meterReadingRefs(t)),
      ...planCommandHandlers(deps, planRefs(t, bus)),
      planRunHandler(deps),
      ...workOrderCommandHandlers(deps, workOrderRefs(t, bus)),
      ...executionCommandHandlers(deps),
      ...workcenterCommandHandlers(deps),
      ...requestCommandHandlers(deps, requestRefs(t, bus)),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
      hasVerifyStep(t.settings),
      ...equipmentTypeQueryHandlers(t.equipmentTypes),
      ...failureCodeQueryHandlers(t.failureCodes),
      ...teamQueryHandlers(t.teams, t.teamLines),
      ...teamLinkQueryHandlers(teamLinks(bus)),
      ...checklistQueryHandlers(t.checklists, t.checklistLines),
      ...equipmentQueryHandlers(t.equipmentList),
      ...equipmentReportQueryHandlers(t.equipmentList),
      ...equipmentExtraQueryHandlers(t.equipmentList),
      ...meterQueryHandlers(t.meters),
      ...meterPanelQueryHandlers(t.meters),
      ...meterReportQueryHandlers(t.meters),
      ...meterReadingQueryHandlers(t.meterReadings),
      ...meterReadingPanelQueryHandlers(t.meterReadings),
      ...meterReadingReportQueryHandlers(t.meterReadings),
      ...planQueryHandlers(t.plans, t.planLines),
      ...planLinkQueryHandlers(planLinks(bus)),
      ...planPanelQueryHandlers(t.plans),
      ...planReportQueryHandlers(t.plans),
      ...planExtraQueryHandlers(t.plans),
      ...workOrderQueryHandlers(t),
      ...workOrderLinkQueryHandlers(workOrderLinks(bus)),
      ...workOrderPanelQueryHandlers(t),
      ...workOrderReportQueryHandlers(t),
      ...workOrderExtraQueryHandlers(t),
      ...requestQueryHandlers(t),
      ...requestLinkQueryHandlers(requestLinks(bus)),
      ...requestPanelQueryHandlers(t),
      ...requestReportQueryHandlers(t),
      ...requestExtraQueryHandlers(t),
      ...executionQueryHandlers(deps),
      ...performanceQueryHandlers(t),
      ...workcenterPanelQueryHandlers(t),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.extensions.declare(EquipmentPanel)
    ctx.events.publish.register({ event: EquipmentDownV1, validate: parseEquipmentDownV1 })
    ctx.events.publish.register({ event: EquipmentUpV1, validate: parseEquipmentUpV1 })
    ctx.customFields.target({ type: 'maintenance.equipment', label: 'Ekipman' })
    ctx.extensions.declare(MeterPanel)
    registerMeterPanels(ctx.extensions)
    registerMeterReadingPanels(ctx.extensions)
    ctx.extensions.declare(PlanPanel)
    registerPlanPanels(ctx.extensions)
    ctx.sequences.define(WorkOrderSequence)
    ctx.extensions.declare(WorkOrderPanel)
    registerWorkOrderPanels(ctx.extensions)
    ctx.events.publish.register({ event: WorkorderDoneV1, validate: parseWorkorderDoneV1 })
    ctx.customFields.target({ type: 'maintenance.work-order', label: 'Bakım iş emri' })
    ctx.sequences.define(RequestSequence)
    registerRequestPanels(ctx.extensions)
    registerWorkcenterEvents(ctx.events.subscribe)
    registerWorkcenterPanel(ctx.extensions)
    ctx.jobs.register(planJob.job)
    ctx.jobs.schedule(planJob.schedule(process.env.ATLAS_MAINTENANCE_PLAN_CRON || '30 5 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    buses = { queries: ctx.queries, commands: ctx.commands, ready: (id) => ctx.isModuleAvailable(id) }
    ctx.logger.info('maintenance modülü hazır')
  },
})
