/** Servisler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { VehiclePanel } from '../../contracts/index.ts'
import { FindServicesForPanel } from '../../application/service-panels.ts'

export function registerServicePanels(extensions: ExtensionRegistry): void {
  extensions.panel(VehiclePanel, {
    id: 'service-vehicle-panel',
    title: 'Servis',
    template: 'fleet::services/_panel',
    permission: 'fleet.service.read',
    async load(input, ctx) {
      const value = input.vehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindServicesForPanel, { field: 'vehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
