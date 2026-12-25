/** DÖF aksiyonları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { CapaPanel } from '../../contracts/index.ts'
import { FindCapaActionsForPanel } from '../../application/capa-action-panels.ts'

export function registerCapaActionPanels(extensions: ExtensionRegistry): void {
  extensions.panel(CapaPanel, {
    id: 'capa-action-capa-panel',
    title: 'Aksiyonlar',
    template: 'quality::capa-actions/_panel',
    permission: 'quality.capa-action.read',
    async load(input, ctx) {
      const value = input.capaId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindCapaActionsForPanel, { field: 'capaId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
