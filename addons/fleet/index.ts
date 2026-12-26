/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule } from '@atlas/sdk'
import { fleetTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { vehicleModelCommandHandlers, vehicleModelQueryHandlers } from './application/vehicle-model.ts'
import { serviceTypeCommandHandlers, serviceTypeQueryHandlers } from './application/service-type.ts'
import { driverCommandHandlers, driverQueryHandlers } from './application/driver.ts'
import { driverRefs } from './infrastructure/adapters/driver-refs.ts'
import { driverLinkQueryHandlers } from './application/driver-links.ts'
import { driverLinks } from './infrastructure/adapters/driver-links.ts'
import { DriverPanel } from './contracts/driver.ts'
import { vehicleCommandHandlers, vehicleQueryHandlers } from './application/vehicle.ts'
import { vehicleRefs } from './infrastructure/adapters/vehicle-refs.ts'
import { vehicleLinkQueryHandlers } from './application/vehicle-links.ts'
import { vehicleLinks } from './infrastructure/adapters/vehicle-links.ts'
import { vehicleReportQueryHandlers } from './application/vehicle-reports.ts'
import { VehiclePanel } from './contracts/vehicle.ts'
import { vehicleExtraQueryHandlers } from './application/vehicle-extras.ts'
import { assignmentCommandHandlers, assignmentQueryHandlers } from './application/assignment.ts'
import { assignmentRefs } from './infrastructure/adapters/assignment-refs.ts'
import { assignmentLinkQueryHandlers } from './application/assignment-links.ts'
import { assignmentLinks } from './infrastructure/adapters/assignment-links.ts'
import { assignmentPanelQueryHandlers } from './application/assignment-panels.ts'
import { registerAssignmentPanels } from './infrastructure/adapters/assignment-panels.ts'
import { assignmentReportQueryHandlers } from './application/assignment-reports.ts'
import { odometerLogCommandHandlers, odometerLogQueryHandlers } from './application/odometer-log.ts'
import { odometerLogRefs } from './infrastructure/adapters/odometer-log-refs.ts'
import { odometerLogLinkQueryHandlers } from './application/odometer-log-links.ts'
import { odometerLogLinks } from './infrastructure/adapters/odometer-log-links.ts'
import { odometerLogPanelQueryHandlers } from './application/odometer-log-panels.ts'
import { registerOdometerLogPanels } from './infrastructure/adapters/odometer-log-panels.ts'
import { odometerLogReportQueryHandlers } from './application/odometer-log-reports.ts'
import { FuelLogSequence, fuelLogCommandHandlers, fuelLogQueryHandlers } from './application/fuel-log.ts'
import { fuelLogRefs } from './infrastructure/adapters/fuel-log-refs.ts'
import { fuelLogLinkQueryHandlers } from './application/fuel-log-links.ts'
import { fuelLogLinks } from './infrastructure/adapters/fuel-log-links.ts'
import { fuelLogPanelQueryHandlers } from './application/fuel-log-panels.ts'
import { registerFuelLogPanels } from './infrastructure/adapters/fuel-log-panels.ts'
import { fuelLogReportQueryHandlers } from './application/fuel-log-reports.ts'
import { cardLineCommandHandlers, cardLineQueryHandlers } from './application/card-line.ts'
import { cardLineRefs } from './infrastructure/adapters/card-line-refs.ts'
import { ComplianceSequence, complianceCommandHandlers, complianceQueryHandlers } from './application/compliance.ts'
import { complianceRefs } from './infrastructure/adapters/compliance-refs.ts'
import { complianceLinkQueryHandlers } from './application/compliance-links.ts'
import { complianceLinks } from './infrastructure/adapters/compliance-links.ts'
import { compliancePanelQueryHandlers } from './application/compliance-panels.ts'
import { registerCompliancePanels } from './infrastructure/adapters/compliance-panels.ts'
import { complianceReportQueryHandlers } from './application/compliance-reports.ts'
import { complianceExtraQueryHandlers } from './application/compliance-extras.ts'
import { ServiceSequence, serviceCommandHandlers, serviceQueryHandlers } from './application/service.ts'
import { serviceRefs } from './infrastructure/adapters/service-refs.ts'
import { serviceLinkQueryHandlers } from './application/service-links.ts'
import { serviceLinks } from './infrastructure/adapters/service-links.ts'
import { servicePanelQueryHandlers } from './application/service-panels.ts'
import { registerServicePanels } from './infrastructure/adapters/service-panels.ts'
import { serviceReportQueryHandlers } from './application/service-reports.ts'
import { IncidentSequence, incidentCommandHandlers, incidentQueryHandlers } from './application/incident.ts'
import { incidentRefs } from './infrastructure/adapters/incident-refs.ts'
import { incidentLinkQueryHandlers } from './application/incident-links.ts'
import { incidentLinks } from './infrastructure/adapters/incident-links.ts'
import { incidentPanelQueryHandlers } from './application/incident-panels.ts'
import { registerIncidentPanels } from './infrastructure/adapters/incident-panels.ts'
import { incidentReportQueryHandlers } from './application/incident-reports.ts'
import { IncidentRecordedV1, parseIncidentRecordedV1 } from './contracts/events/incident-recorded.v1.ts'
import { ComplianceExpiringV1, parseComplianceExpiringV1 } from './contracts/events/compliance-expiring.v1.ts'
import { incidentExtraQueryHandlers } from './application/incident-extras.ts'
import { statementCommandHandlers, cardLineRules, postCardLine } from './application/statement.ts'
import { assertSellable, assignmentRules, complianceRules, driverRules, fuelRules, incidentRules, odometerRules, serviceRules, vehicleRules } from './application/record-rules.ts'
import { lookupQueryHandlers } from './application/lookups.ts'
import { billingCommandHandlers } from './application/billing.ts'
import { daily, dailyCommandHandler } from './application/daily.ts'
import { overviewQueryHandlers } from './application/overview.ts'
import { fleetReportQueryHandlers } from './application/fleet-reports.ts'
import { fleetServices, type Buses } from './infrastructure/adapters/services.ts'
// atlas:imports

let buses: Buses | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const ready = () => {
      if (!buses) throw new Error('fleet modülü henüz hazır değil')
      return buses
    }
    const bus = () => ready().queries
    const t = fleetTables(ctx.data)
    const deps = { t, s: fleetServices(ready) }
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...vehicleModelCommandHandlers(t.vehicleModels),
      ...serviceTypeCommandHandlers(t.serviceTypes),
      ...driverCommandHandlers(t.drivers, driverRefs(bus), driverRules(deps)),
      ...vehicleCommandHandlers(t.vehicles, vehicleRefs(t, bus), vehicleRules(deps), assertSellable(deps)),
      ...assignmentCommandHandlers(t.assignments, assignmentRefs(t), assignmentRules(deps)),
      ...odometerLogCommandHandlers(t.odometerLogs, odometerLogRefs(t), odometerRules(deps)),
      ...fuelLogCommandHandlers(t.fuelLogs, fuelLogRefs(t), fuelRules(deps)),
      ...cardLineCommandHandlers(t.cardLines, cardLineRefs(t), cardLineRules(deps), postCardLine(deps, fuelLogRefs(t))),
      ...complianceCommandHandlers(t.compliances, complianceRefs(t), complianceRules(deps)),
      ...serviceCommandHandlers(t.services, serviceRefs(t), serviceRules(deps)),
      ...incidentCommandHandlers(t.incidents, incidentRefs(t), incidentRules(deps)),
      ...statementCommandHandlers(deps, fuelLogRefs(t)),
      ...billingCommandHandlers(deps),
      dailyCommandHandler(deps),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
      ...vehicleModelQueryHandlers(t.vehicleModels),
      ...serviceTypeQueryHandlers(t.serviceTypes),
      ...driverQueryHandlers(t.drivers),
      ...driverLinkQueryHandlers(driverLinks(bus)),
      ...vehicleQueryHandlers(t.vehicles),
      ...vehicleLinkQueryHandlers(t.vehicles, vehicleLinks(bus)),
      ...vehicleReportQueryHandlers(t.vehicles),
      ...vehicleExtraQueryHandlers(t.vehicles),
      ...assignmentQueryHandlers(t.assignments),
      ...assignmentLinkQueryHandlers(assignmentLinks(bus)),
      ...assignmentPanelQueryHandlers(t.assignments),
      ...assignmentReportQueryHandlers(t.assignments),
      ...odometerLogQueryHandlers(t.odometerLogs),
      ...odometerLogLinkQueryHandlers(odometerLogLinks(bus)),
      ...odometerLogPanelQueryHandlers(t.odometerLogs),
      ...odometerLogReportQueryHandlers(t.odometerLogs),
      ...fuelLogQueryHandlers(t.fuelLogs),
      ...fuelLogLinkQueryHandlers(fuelLogLinks(bus)),
      ...fuelLogPanelQueryHandlers(t.fuelLogs),
      ...fuelLogReportQueryHandlers(t.fuelLogs),
      ...cardLineQueryHandlers(t.cardLines),
      ...complianceQueryHandlers(t.compliances),
      ...complianceLinkQueryHandlers(complianceLinks(bus)),
      ...compliancePanelQueryHandlers(t.compliances),
      ...complianceReportQueryHandlers(t.compliances),
      ...complianceExtraQueryHandlers(t.compliances),
      ...serviceQueryHandlers(t.services),
      ...serviceLinkQueryHandlers(serviceLinks(bus)),
      ...servicePanelQueryHandlers(t.services),
      ...serviceReportQueryHandlers(t.services),
      ...incidentQueryHandlers(t.incidents),
      ...incidentLinkQueryHandlers(incidentLinks(bus)),
      ...incidentPanelQueryHandlers(t.incidents),
      ...incidentReportQueryHandlers(t.incidents),
      ...incidentExtraQueryHandlers(t.incidents),
      ...lookupQueryHandlers(deps),
      ...overviewQueryHandlers(deps),
      ...fleetReportQueryHandlers(deps),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.extensions.declare(DriverPanel)
    ctx.extensions.declare(VehiclePanel)
    ctx.customFields.target({ type: 'fleet.vehicle', label: 'Araç' })
    registerAssignmentPanels(ctx.extensions)
    registerOdometerLogPanels(ctx.extensions)
    ctx.sequences.define(FuelLogSequence)
    registerFuelLogPanels(ctx.extensions)
    ctx.sequences.define(ComplianceSequence)
    registerCompliancePanels(ctx.extensions)
    ctx.sequences.define(ServiceSequence)
    registerServicePanels(ctx.extensions)
    ctx.sequences.define(IncidentSequence)
    registerIncidentPanels(ctx.extensions)
    ctx.events.publish.register({ event: IncidentRecordedV1, validate: parseIncidentRecordedV1 })
    ctx.events.publish.register({ event: ComplianceExpiringV1, validate: parseComplianceExpiringV1 })
    ctx.jobs.register(daily.job)
    ctx.jobs.schedule(daily.schedule(process.env.ATLAS_FLEET_DAILY_CRON || '30 6 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    buses = { queries: ctx.queries, commands: ctx.commands, ready: (id) => ctx.isModuleAvailable(id) }
    ctx.logger.info('fleet modülü hazır')
  },
})
