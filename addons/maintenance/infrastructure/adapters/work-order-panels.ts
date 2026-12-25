/** Bakım iş emirleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EquipmentPanel, PlanPanel } from '../../contracts/index.ts'
import { FindWorkOrdersForPanel } from '../../application/work-order-panels.ts'

export function registerWorkOrderPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EquipmentPanel, {
    id: 'work-order-equipment-panel',
    title: 'Bakım iş emirleri',
    template: 'maintenance::work-orders/_panel',
    permission: 'maintenance.work-order.read',
    async load(input, ctx) {
      const value = input.equipmentId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindWorkOrdersForPanel, { field: 'equipmentId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(PlanPanel, {
    id: 'work-order-plan-panel',
    title: 'Bu plandan açılan iş emirleri',
    template: 'maintenance::work-orders/_panel',
    permission: 'maintenance.work-order.read',
    async load(input, ctx) {
      const value = input.planId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindWorkOrdersForPanel, { field: 'planId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
