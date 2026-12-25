/** Hasar ve cezalar: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { DriverPanel, VehiclePanel } from '../../contracts/index.ts'
import { FindIncidentsForPanel } from '../../application/incident-panels.ts'

export function registerIncidentPanels(extensions: ExtensionRegistry): void {
  extensions.panel(VehiclePanel, {
    id: 'incident-vehicle-panel',
    title: 'Hasar ve ceza',
    template: 'fleet::incidents/_panel',
    permission: 'fleet.incident.read',
    async load(input, ctx) {
      const value = input.vehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindIncidentsForPanel, { field: 'vehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(DriverPanel, {
    id: 'incident-driver-panel',
    title: 'Hasar ve ceza',
    template: 'fleet::incidents/_panel',
    permission: 'fleet.incident.read',
    async load(input, ctx) {
      const value = input.driverId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindIncidentsForPanel, { field: 'driverId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
