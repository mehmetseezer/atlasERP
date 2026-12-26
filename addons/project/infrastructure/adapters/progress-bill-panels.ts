/** Hakedişler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { ProjectPanel } from '../../contracts/index.ts'
import { FindProgressBillsForPanel } from '../../application/progress-bill-panels.ts'

export function registerProgressBillPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ProjectPanel, {
    id: 'progress-bill-project-panel',
    title: 'Hakedişler',
    template: 'project::progress-bills/_panel',
    permission: 'project.progress-bill.read',
    async load(input, ctx) {
      const value = input.projectId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindProgressBillsForPanel, { field: 'projectId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
