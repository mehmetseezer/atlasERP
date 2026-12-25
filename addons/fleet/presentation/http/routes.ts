import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import { GetVehicleModel } from '../../contracts/vehicle-model.ts'
import * as vehicleModel from './controllers/vehicle-model.controller.ts'
import { GetServiceType } from '../../contracts/service-type.ts'
import * as serviceType from './controllers/service-type.controller.ts'
import { GetDriver } from '../../contracts/driver.ts'
import * as driver from './controllers/driver.controller.ts'
import { GetVehicle, GetVehicleTimeline } from '../../contracts/vehicle.ts'
import * as vehicle from './controllers/vehicle.controller.ts'
import * as vehicleReports from './controllers/vehicle-reports.controller.ts'
import { GetAssignment } from '../../contracts/assignment.ts'
import * as assignment from './controllers/assignment.controller.ts'
import * as assignmentReports from './controllers/assignment-reports.controller.ts'
import { GetOdometerLog } from '../../contracts/odometer-log.ts'
import * as odometerLog from './controllers/odometer-log.controller.ts'
import * as odometerLogReports from './controllers/odometer-log-reports.controller.ts'
import { GetFuelLog } from '../../contracts/fuel-log.ts'
import * as fuelLog from './controllers/fuel-log.controller.ts'
import * as fuelLogReports from './controllers/fuel-log-reports.controller.ts'
import { GetCardLine } from '../../contracts/card-line.ts'
import * as cardLine from './controllers/card-line.controller.ts'
import { GetCompliance, GetComplianceTimeline } from '../../contracts/compliance.ts'
import * as compliance from './controllers/compliance.controller.ts'
import * as complianceReports from './controllers/compliance-reports.controller.ts'
import * as complianceCalendar from './controllers/compliance-calendar.controller.ts'
import { GetService } from '../../contracts/service.ts'
import * as service from './controllers/service.controller.ts'
import * as serviceReports from './controllers/service-reports.controller.ts'
import { GetIncident, GetIncidentTimeline } from '../../contracts/incident.ts'
import * as incident from './controllers/incident.controller.ts'
import * as incidentReports from './controllers/incident-reports.controller.ts'
import * as statement from './controllers/statement.controller.ts'
import * as reports from './controllers/reports.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'vehicle-models.index': { mine: true },
  'service-types.index': {},
  'drivers.index': { mine: true },
  'vehicles.index': { mine: true, open: true },
  'assignments.index': { mine: true },
  'odometer-logs.index': { mine: true },
  'fuel-logs.index': { mine: true },
  'card-lines.index': { mine: true, open: true },
  'compliances.index': { mine: true },
  'services.index': { mine: true },
  'incidents.index': { mine: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'vehicle-models.show': { type: 'fleet.vehicle-model', read: GetVehicleModel, edit: 'fleet.vehicle-model.update' },
  'service-types.show': { type: 'fleet.service-type', read: GetServiceType, edit: 'fleet.service-type.update' },
  'drivers.show': { type: 'fleet.driver', read: GetDriver, edit: 'fleet.driver.update' },
  'vehicles.show': { type: 'fleet.vehicle', read: GetVehicle, edit: 'fleet.vehicle.update', timeline: GetVehicleTimeline },
  'assignments.show': { type: 'fleet.assignment', read: GetAssignment, edit: 'fleet.assignment.update' },
  'odometer-logs.show': { type: 'fleet.odometer-log', read: GetOdometerLog, edit: 'fleet.odometer-log.update' },
  'fuel-logs.show': { type: 'fleet.fuel-log', read: GetFuelLog, edit: 'fleet.fuel-log.update' },
  'card-lines.show': { type: 'fleet.card-line', read: GetCardLine, edit: 'fleet.card-line.update' },
  'compliances.show': { type: 'fleet.compliance', read: GetCompliance, edit: 'fleet.compliance.update', timeline: GetComplianceTimeline },
  'services.show': { type: 'fleet.service', read: GetService, edit: 'fleet.service.update' },
  'incidents.show': { type: 'fleet.incident', read: GetIncident, edit: 'fleet.incident.update', timeline: GetIncidentTimeline },
  // atlas:records
}

/** Filo ekranları: /fleet/... */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('fleet.workspace.read'), workspace.index],
    ['GET', '/settings', 'settings.show', p('fleet.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('fleet.settings.manage'), settings.update],
    ['GET', '/vehicle-models', 'vehicle-models.index', p('fleet.vehicle-model.read'), vehicleModel.index],
    ['GET', '/vehicle-models/new', 'vehicle-models.new', p('fleet.vehicle-model.create'), vehicleModel.create],
    ['POST', '/vehicle-models', 'vehicle-models.store', p('fleet.vehicle-model.create'), vehicleModel.store],
    ['GET', '/vehicle-models/:id', 'vehicle-models.show', p('fleet.vehicle-model.read'), vehicleModel.show],
    ['POST', '/vehicle-models/:id', 'vehicle-models.update', p('fleet.vehicle-model.update'), vehicleModel.update],
    ['GET', '/vehicle-models/:id/delete', 'vehicle-models.delete', p('fleet.vehicle-model.delete'), vehicleModel.confirmDelete],
    ['POST', '/vehicle-models/:id/delete', 'vehicle-models.destroy', p('fleet.vehicle-model.delete'), vehicleModel.destroy],
    ['GET', '/service-types', 'service-types.index', p('fleet.service-type.read'), serviceType.index],
    ['GET', '/service-types/new', 'service-types.new', p('fleet.service-type.create'), serviceType.create],
    ['POST', '/service-types', 'service-types.store', p('fleet.service-type.create'), serviceType.store],
    ['POST', '/service-types/defaults', 'service-types.defaults', p('fleet.service-type.create'), serviceType.loadDefaults],
    ['GET', '/service-types/:id', 'service-types.show', p('fleet.service-type.read'), serviceType.show],
    ['POST', '/service-types/:id', 'service-types.update', p('fleet.service-type.update'), serviceType.update],
    ['GET', '/service-types/:id/delete', 'service-types.delete', p('fleet.service-type.delete'), serviceType.confirmDelete],
    ['POST', '/service-types/:id/delete', 'service-types.destroy', p('fleet.service-type.delete'), serviceType.destroy],
    ['GET', '/drivers', 'drivers.index', p('fleet.driver.read'), driver.index],
    ['GET', '/drivers/new', 'drivers.new', p('fleet.driver.create'), driver.create],
    ['POST', '/drivers', 'drivers.store', p('fleet.driver.create'), driver.store],
    ['GET', '/drivers/:id', 'drivers.show', p('fleet.driver.read'), driver.show],
    ['POST', '/drivers/:id', 'drivers.update', p('fleet.driver.update'), driver.update],
    ['GET', '/drivers/:id/delete', 'drivers.delete', p('fleet.driver.delete'), driver.confirmDelete],
    ['POST', '/drivers/:id/delete', 'drivers.destroy', p('fleet.driver.delete'), driver.destroy],
    ['GET', '/vehicles', 'vehicles.index', p('fleet.vehicle.read'), vehicle.index],
    ['GET', '/vehicles/new', 'vehicles.new', p('fleet.vehicle.create'), vehicle.create],
    ['GET', '/vehicles/export', 'vehicles.export', p('fleet.vehicle.export'), vehicleReports.exportAll],
    ['POST', '/vehicles', 'vehicles.store', p('fleet.vehicle.create'), vehicle.store],
    ['GET', '/vehicles/:id', 'vehicles.show', p('fleet.vehicle.read'), vehicle.show],
    ['POST', '/vehicles/:id', 'vehicles.update', p('fleet.vehicle.update'), vehicle.update],
    ['GET', '/vehicles/:id/delete', 'vehicles.delete', p('fleet.vehicle.delete'), vehicle.confirmDelete],
    ['POST', '/vehicles/:id/delete', 'vehicles.destroy', p('fleet.vehicle.delete'), vehicle.destroy],
    ['POST', '/vehicles/:id/service', 'vehicles.service', p('fleet.vehicle.service'), vehicle.act('service')],
    ['POST', '/vehicles/:id/activate', 'vehicles.activate', p('fleet.vehicle.activate'), vehicle.act('activate')],
    ['POST', '/vehicles/:id/deactivate', 'vehicles.deactivate', p('fleet.vehicle.deactivate'), vehicle.act('deactivate')],
    ['POST', '/vehicles/:id/sell', 'vehicles.sell', p('fleet.vehicle.sell'), vehicle.act('sell')],
    ['GET', '/assignments', 'assignments.index', p('fleet.assignment.read'), assignment.index],
    ['GET', '/assignments/new', 'assignments.new', p('fleet.assignment.create'), assignment.create],
    ['GET', '/assignments/export', 'assignments.export', p('fleet.assignment.export'), assignmentReports.exportAll],
    ['POST', '/assignments', 'assignments.store', p('fleet.assignment.create'), assignment.store],
    ['GET', '/assignments/:id', 'assignments.show', p('fleet.assignment.read'), assignment.show],
    ['POST', '/assignments/:id', 'assignments.update', p('fleet.assignment.update'), assignment.update],
    ['GET', '/assignments/:id/delete', 'assignments.delete', p('fleet.assignment.delete'), assignment.confirmDelete],
    ['POST', '/assignments/:id/delete', 'assignments.destroy', p('fleet.assignment.delete'), assignment.destroy],
    ['GET', '/odometer-logs', 'odometer-logs.index', p('fleet.odometer-log.read'), odometerLog.index],
    ['GET', '/odometer-logs/new', 'odometer-logs.new', p('fleet.odometer-log.create'), odometerLog.create],
    ['GET', '/odometer-logs/export', 'odometer-logs.export', p('fleet.odometer-log.export'), odometerLogReports.exportAll],
    ['POST', '/odometer-logs', 'odometer-logs.store', p('fleet.odometer-log.create'), odometerLog.store],
    ['GET', '/odometer-logs/:id', 'odometer-logs.show', p('fleet.odometer-log.read'), odometerLog.show],
    ['POST', '/odometer-logs/:id', 'odometer-logs.update', p('fleet.odometer-log.update'), odometerLog.update],
    ['GET', '/odometer-logs/:id/delete', 'odometer-logs.delete', p('fleet.odometer-log.delete'), odometerLog.confirmDelete],
    ['POST', '/odometer-logs/:id/delete', 'odometer-logs.destroy', p('fleet.odometer-log.delete'), odometerLog.destroy],
    ['GET', '/fuel-logs', 'fuel-logs.index', p('fleet.fuel-log.read'), fuelLog.index],
    ['GET', '/fuel-logs/new', 'fuel-logs.new', p('fleet.fuel-log.create'), fuelLog.create],
    ['GET', '/fuel-logs/export', 'fuel-logs.export', p('fleet.fuel-log.export'), fuelLogReports.exportAll],
    ['GET', '/fuel-logs/reports/summary', 'fuel-logs.report-summary', p('fleet.fuel-log.report'), fuelLogReports.report('summary')],
    ['GET', '/fuel-logs/reports/summary/export', 'fuel-logs.report-summary-export', p('fleet.fuel-log.export'), fuelLogReports.exportReport('summary')],
    ['POST', '/fuel-logs', 'fuel-logs.store', p('fleet.fuel-log.create'), fuelLog.store],
    ['GET', '/fuel-logs/:id', 'fuel-logs.show', p('fleet.fuel-log.read'), fuelLog.show],
    ['POST', '/fuel-logs/:id', 'fuel-logs.update', p('fleet.fuel-log.update'), fuelLog.update],
    ['GET', '/fuel-logs/:id/delete', 'fuel-logs.delete', p('fleet.fuel-log.delete'), fuelLog.confirmDelete],
    ['POST', '/fuel-logs/:id/delete', 'fuel-logs.destroy', p('fleet.fuel-log.delete'), fuelLog.destroy],
    ['GET', '/card-lines', 'card-lines.index', p('fleet.card-line.read'), cardLine.index],
    ['GET', '/card-lines/new', 'card-lines.new', p('fleet.card-line.create'), cardLine.create],
    ['POST', '/card-lines', 'card-lines.store', p('fleet.card-line.create'), cardLine.store],
    ['GET', '/card-lines/import', 'card-lines.import', p('fleet.card-line.import'), statement.importForm],
    ['GET', '/card-lines/import/template', 'card-lines.import-template', p('fleet.card-line.import'), statement.template],
    ['GET', '/card-lines/:id', 'card-lines.show', p('fleet.card-line.read'), cardLine.show],
    ['POST', '/card-lines/:id', 'card-lines.update', p('fleet.card-line.update'), cardLine.update],
    ['GET', '/card-lines/:id/delete', 'card-lines.delete', p('fleet.card-line.delete'), cardLine.confirmDelete],
    ['POST', '/card-lines/:id/delete', 'card-lines.destroy', p('fleet.card-line.delete'), cardLine.destroy],
    ['POST', '/card-lines/:id/post', 'card-lines.post', p('fleet.card-line.post'), cardLine.act('post')],
    ['POST', '/card-lines/:id/ignore', 'card-lines.ignore', p('fleet.card-line.ignore'), cardLine.act('ignore')],
    ['POST', '/card-lines/:id/reopen', 'card-lines.reopen', p('fleet.card-line.reopen'), cardLine.act('reopen')],
    ['GET', '/compliances', 'compliances.index', p('fleet.compliance.read'), compliance.index],
    ['GET', '/compliances/new', 'compliances.new', p('fleet.compliance.create'), compliance.create],
    ['GET', '/compliances/export', 'compliances.export', p('fleet.compliance.export'), complianceReports.exportAll],
    ['GET', '/compliances/calendar', 'compliances.calendar', p('fleet.compliance.read'), complianceCalendar.calendar],
    ['POST', '/compliances', 'compliances.store', p('fleet.compliance.create'), compliance.store],
    ['GET', '/compliances/:id', 'compliances.show', p('fleet.compliance.read'), compliance.show],
    ['POST', '/compliances/:id', 'compliances.update', p('fleet.compliance.update'), compliance.update],
    ['GET', '/compliances/:id/delete', 'compliances.delete', p('fleet.compliance.delete'), compliance.confirmDelete],
    ['POST', '/compliances/:id/delete', 'compliances.destroy', p('fleet.compliance.delete'), compliance.destroy],
    ['GET', '/services', 'services.index', p('fleet.service.read'), service.index],
    ['GET', '/services/new', 'services.new', p('fleet.service.create'), service.create],
    ['GET', '/services/export', 'services.export', p('fleet.service.export'), serviceReports.exportAll],
    ['GET', '/services/reports/summary', 'services.report-summary', p('fleet.service.report'), serviceReports.report('summary')],
    ['GET', '/services/reports/summary/export', 'services.report-summary-export', p('fleet.service.export'), serviceReports.exportReport('summary')],
    ['POST', '/services', 'services.store', p('fleet.service.create'), service.store],
    ['GET', '/services/:id', 'services.show', p('fleet.service.read'), service.show],
    ['POST', '/services/:id', 'services.update', p('fleet.service.update'), service.update],
    ['GET', '/services/:id/delete', 'services.delete', p('fleet.service.delete'), service.confirmDelete],
    ['POST', '/services/:id/delete', 'services.destroy', p('fleet.service.delete'), service.destroy],
    ['GET', '/incidents', 'incidents.index', p('fleet.incident.read'), incident.index],
    ['GET', '/incidents/new', 'incidents.new', p('fleet.incident.create'), incident.create],
    ['GET', '/incidents/export', 'incidents.export', p('fleet.incident.export'), incidentReports.exportAll],
    ['GET', '/incidents/reports/summary', 'incidents.report-summary', p('fleet.incident.report'), incidentReports.report('summary')],
    ['GET', '/incidents/reports/summary/export', 'incidents.report-summary-export', p('fleet.incident.export'), incidentReports.exportReport('summary')],
    ['POST', '/incidents', 'incidents.store', p('fleet.incident.create'), incident.store],
    ['GET', '/incidents/:id', 'incidents.show', p('fleet.incident.read'), incident.show],
    ['POST', '/incidents/:id', 'incidents.update', p('fleet.incident.update'), incident.update],
    ['GET', '/incidents/:id/delete', 'incidents.delete', p('fleet.incident.delete'), incident.confirmDelete],
    ['POST', '/incidents/:id/delete', 'incidents.destroy', p('fleet.incident.delete'), incident.destroy],
    ['POST', '/fuel-logs/:id/bill', 'fuel-logs.bill', p('fleet.bill.create'), fuelLog.bill],
    ['POST', '/services/:id/bill', 'services.bill', p('fleet.bill.create'), service.bill],
    ['GET', '/reports', 'reports.index', p('fleet.report.read'), reports.index],
    ['GET', '/reports/export', 'reports.export', p('fleet.report.read'), reports.exportCsv],
    ['POST', '/daily', 'daily.run', p('fleet.compliance.run'), workspace.runDaily],
    // atlas:routes
  ]
  // /card-lines/:id kalıbından önce bağlanmalı.
  http.route({ method: 'POST', path: '/card-lines/import', name: 'card-lines.import-store', access: p('fleet.card-line.import'), uploads: true, handle: statement.importStore })
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
