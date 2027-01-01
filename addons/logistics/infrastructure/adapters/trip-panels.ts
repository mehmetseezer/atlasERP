/** Seferler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { CarrierPanel, CarrierVehiclePanel } from '../../contracts/index.ts'
import { VehiclePanel as FleetVehiclePanel } from '@atlas/addon-fleet/contracts'
import { FindTripsForPanel } from '../../application/trip-panels.ts'

export function registerTripPanels(extensions: ExtensionRegistry): void {
  extensions.panel(CarrierPanel, {
    id: 'trip-carrier-panel',
    title: 'Seferler',
    template: 'logistics::trips/_panel',
    permission: 'logistics.trip.read',
    async load(input, ctx) {
      const value = input.carrierId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTripsForPanel, { field: 'carrierId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(CarrierVehiclePanel, {
    id: 'trip-carrier-vehicle-panel',
    title: 'Seferler',
    template: 'logistics::trips/_panel',
    permission: 'logistics.trip.read',
    async load(input, ctx) {
      const value = input.carrierVehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTripsForPanel, { field: 'carrierVehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(FleetVehiclePanel, {
    id: 'trip-vehicle-panel',
    title: 'Seferler',
    template: 'logistics::trips/_panel',
    permission: 'logistics.trip.read',
    async load(input, ctx) {
      const value = input.vehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTripsForPanel, { field: 'vehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
