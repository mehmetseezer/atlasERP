/** Yakıt kayıtları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { DriverPanel, VehiclePanel } from '../../contracts/index.ts'
import { FindFuelLogsForPanel } from '../../application/fuel-log-panels.ts'

export function registerFuelLogPanels(extensions: ExtensionRegistry): void {
  extensions.panel(VehiclePanel, {
    id: 'fuel-log-vehicle-panel',
    title: 'Yakıt',
    template: 'fleet::fuel-logs/_panel',
    permission: 'fleet.fuel-log.read',
    async load(input, ctx) {
      const value = input.vehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindFuelLogsForPanel, { field: 'vehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(DriverPanel, {
    id: 'fuel-log-driver-panel',
    title: 'Yakıt',
    template: 'fleet::fuel-logs/_panel',
    permission: 'fleet.fuel-log.read',
    async load(input, ctx) {
      const value = input.driverId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindFuelLogsForPanel, { field: 'driverId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
