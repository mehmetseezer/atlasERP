/** Dış şoförler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { CarrierPanel } from '../../contracts/index.ts'
import { FindCarrierDriversForPanel } from '../../application/carrier-driver-panels.ts'

export function registerCarrierDriverPanels(extensions: ExtensionRegistry): void {
  extensions.panel(CarrierPanel, {
    id: 'carrier-driver-carrier-panel',
    title: 'Şoförler',
    template: 'logistics::carrier-drivers/_panel',
    permission: 'logistics.carrier-driver.read',
    async load(input, ctx) {
      const value = input.carrierId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindCarrierDriversForPanel, { field: 'carrierId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
