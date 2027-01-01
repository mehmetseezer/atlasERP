/** Belgeler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { CarrierDriverPanel, CarrierPanel, CarrierVehiclePanel } from '../../contracts/index.ts'
import { DriverPanel as FleetDriverPanel, VehiclePanel as FleetVehiclePanel } from '@atlas/addon-fleet/contracts'
import { FindDocumentsForPanel } from '../../application/document-panels.ts'

export function registerDocumentPanels(extensions: ExtensionRegistry): void {
  extensions.panel(CarrierPanel, {
    id: 'document-carrier-panel',
    title: 'Belgeler',
    template: 'logistics::documents/_panel',
    permission: 'logistics.document.read',
    async load(input, ctx) {
      const value = input.carrierId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindDocumentsForPanel, { field: 'carrierId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(CarrierVehiclePanel, {
    id: 'document-carrier-vehicle-panel',
    title: 'Belgeler',
    template: 'logistics::documents/_panel',
    permission: 'logistics.document.read',
    async load(input, ctx) {
      const value = input.carrierVehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindDocumentsForPanel, { field: 'carrierVehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(CarrierDriverPanel, {
    id: 'document-carrier-driver-panel',
    title: 'Belgeler',
    template: 'logistics::documents/_panel',
    permission: 'logistics.document.read',
    async load(input, ctx) {
      const value = input.carrierDriverId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindDocumentsForPanel, { field: 'carrierDriverId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(FleetVehiclePanel, {
    id: 'document-vehicle-panel',
    title: 'Nakliye belgeleri',
    template: 'logistics::documents/_panel',
    permission: 'logistics.document.read',
    async load(input, ctx) {
      const value = input.vehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindDocumentsForPanel, { field: 'vehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(FleetDriverPanel, {
    id: 'document-driver-panel',
    title: 'Nakliye belgeleri',
    template: 'logistics::documents/_panel',
    permission: 'logistics.document.read',
    async load(input, ctx) {
      const value = input.driverId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindDocumentsForPanel, { field: 'driverId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
