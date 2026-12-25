/** Km okumaları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { VehiclePanel } from '../../contracts/index.ts'
import { FindOdometerLogsForPanel } from '../../application/odometer-log-panels.ts'

export function registerOdometerLogPanels(extensions: ExtensionRegistry): void {
  extensions.panel(VehiclePanel, {
    id: 'odometer-log-vehicle-panel',
    title: 'Km okumaları',
    template: 'fleet::odometer-logs/_panel',
    permission: 'fleet.odometer-log.read',
    async load(input, ctx) {
      const value = input.vehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindOdometerLogsForPanel, { field: 'vehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
