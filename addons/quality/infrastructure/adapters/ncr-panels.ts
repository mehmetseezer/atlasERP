/** Uygunsuzluklar: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { CapaPanel, InspectionPanel } from '../../contracts/index.ts'
import { FindNcrsForPanel } from '../../application/ncr-panels.ts'

export function registerNcrPanels(extensions: ExtensionRegistry): void {
  extensions.panel(InspectionPanel, {
    id: 'ncr-inspection-panel',
    title: 'Uygunsuzluklar',
    template: 'quality::ncrs/_panel',
    permission: 'quality.ncr.read',
    async load(input, ctx) {
      const value = input.inspectionId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindNcrsForPanel, { field: 'inspectionId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(CapaPanel, {
    id: 'ncr-capa-panel',
    title: 'Uygunsuzluklar',
    template: 'quality::ncrs/_panel',
    permission: 'quality.ncr.read',
    async load(input, ctx) {
      const value = input.capaId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindNcrsForPanel, { field: 'capaId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
