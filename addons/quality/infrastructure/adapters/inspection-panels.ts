/** Muayeneler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { PlanPanel } from '../../contracts/index.ts'
import { FindInspectionsForPanel } from '../../application/inspection-panels.ts'

export function registerInspectionPanels(extensions: ExtensionRegistry): void {
  extensions.panel(PlanPanel, {
    id: 'inspection-plan-panel',
    title: 'Muayeneler',
    template: 'quality::inspections/_panel',
    permission: 'quality.inspection.read',
    async load(input, ctx) {
      const value = input.planId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindInspectionsForPanel, { field: 'planId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
