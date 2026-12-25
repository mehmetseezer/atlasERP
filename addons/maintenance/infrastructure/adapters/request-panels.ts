/** Arıza bildirimleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EquipmentPanel, WorkOrderPanel } from '../../contracts/index.ts'
import { FindRequestsForPanel } from '../../application/request-panels.ts'

export function registerRequestPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EquipmentPanel, {
    id: 'request-equipment-panel',
    title: 'Arıza bildirimleri',
    template: 'maintenance::requests/_panel',
    permission: 'maintenance.request.read',
    async load(input, ctx) {
      const value = input.equipmentId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindRequestsForPanel, { field: 'equipmentId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(WorkOrderPanel, {
    id: 'request-work-order-panel',
    title: 'Arıza bildirimleri',
    template: 'maintenance::requests/_panel',
    permission: 'maintenance.request.read',
    async load(input, ctx) {
      const value = input.workOrderId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindRequestsForPanel, { field: 'workOrderId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
