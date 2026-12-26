/** Kilometre taşları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { ProjectPanel } from '../../contracts/index.ts'
import { FindMilestonesForPanel } from '../../application/milestone-panels.ts'

export function registerMilestonePanels(extensions: ExtensionRegistry): void {
  extensions.panel(ProjectPanel, {
    id: 'milestone-project-panel',
    title: 'Kilometre taşları',
    template: 'project::milestones/_panel',
    permission: 'project.milestone.read',
    async load(input, ctx) {
      const value = input.projectId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindMilestonesForPanel, { field: 'projectId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
