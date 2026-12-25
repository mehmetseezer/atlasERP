/** Sayaçlar: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EquipmentPanel } from '../../contracts/index.ts'
import { FindMetersForPanel } from '../../application/meter-panels.ts'

export function registerMeterPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EquipmentPanel, {
    id: 'meter-equipment-panel',
    title: 'Sayaçlar',
    template: 'maintenance::meters/_panel',
    permission: 'maintenance.meter.read',
    async load(input, ctx) {
      const value = input.equipmentId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindMetersForPanel, { field: 'equipmentId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
