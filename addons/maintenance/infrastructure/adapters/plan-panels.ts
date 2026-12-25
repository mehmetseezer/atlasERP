/** Bakım planları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EquipmentPanel } from '../../contracts/index.ts'
import { FindPlansForPanel } from '../../application/plan-panels.ts'

export function registerPlanPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EquipmentPanel, {
    id: 'plan-equipment-panel',
    title: 'Bakım planları',
    template: 'maintenance::plans/_panel',
    permission: 'maintenance.plan.read',
    async load(input, ctx) {
      const value = input.equipmentId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindPlansForPanel, { field: 'equipmentId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
