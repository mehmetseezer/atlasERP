/** Yasal takip: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { VehiclePanel } from '../../contracts/index.ts'
import { FindCompliancesForPanel } from '../../application/compliance-panels.ts'

export function registerCompliancePanels(extensions: ExtensionRegistry): void {
  extensions.panel(VehiclePanel, {
    id: 'compliance-vehicle-panel',
    title: 'Yasal takip',
    template: 'fleet::compliances/_panel',
    permission: 'fleet.compliance.read',
    async load(input, ctx) {
      const value = input.vehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindCompliancesForPanel, { field: 'vehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
