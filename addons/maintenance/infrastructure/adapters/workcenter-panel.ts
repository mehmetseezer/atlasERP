/** Üretimdeki iş merkezi ekranında bağlı ekipman ve açık bakım işleri (genişleme noktası: manufacturing.workcenter-panel). */
import type { ExtensionRegistry } from '@atlas/sdk'
import { WorkcenterPanel } from '@atlas/addon-manufacturing/contracts'
import { EquipmentMachine } from '../../contracts/index.ts'
import { FindWorkcenterEquipment } from '../../application/workcenter-panel.ts'

export function registerWorkcenterPanel(extensions: ExtensionRegistry): void {
  extensions.panel(WorkcenterPanel, {
    id: 'workcenter-equipment',
    title: 'Bakım',
    template: 'maintenance::equipment-list/_workcenter_panel',
    permission: 'maintenance.equipment.read',
    async load(input, ctx) {
      const rows = await ctx.queries.ask(FindWorkcenterEquipment, { workcenterId: input.workcenterId })
      if (!rows.length) return undefined
      return { rows: rows.map((r) => ({ ...r, badge: { text: EquipmentMachine.states.find((s) => s.id === r.status)?.label ?? r.status, variant: { operational: 'success', down: 'danger', in_maintenance: 'warning', retired: 'neutral' }[r.status] } })) }
    },
  })
}
