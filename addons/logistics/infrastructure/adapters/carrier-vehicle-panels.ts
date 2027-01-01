/** Dış araçlar: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { CarrierPanel } from '../../contracts/index.ts'
import { FindCarrierVehiclesForPanel } from '../../application/carrier-vehicle-panels.ts'

export function registerCarrierVehiclePanels(extensions: ExtensionRegistry): void {
  extensions.panel(CarrierPanel, {
    id: 'carrier-vehicle-carrier-panel',
    title: 'Araçlar',
    template: 'logistics::carrier-vehicles/_panel',
    permission: 'logistics.carrier-vehicle.read',
    async load(input, ctx) {
      const value = input.carrierId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindCarrierVehiclesForPanel, { field: 'carrierId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
