/** Projeler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { PartnerPanel as ContactsPartnerPanel } from '@atlas/addon-contacts/contracts'
import { FindProjectsForPanel } from '../../application/project-panels.ts'

export function registerProjectPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ContactsPartnerPanel, {
    id: 'project-partner-panel',
    title: 'Projeler',
    template: 'project::projects/_panel',
    permission: 'project.project.read',
    async load(input, ctx) {
      const value = input.partnerId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindProjectsForPanel, { field: 'partnerId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
