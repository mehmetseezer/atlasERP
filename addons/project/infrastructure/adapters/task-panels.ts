/** Görevler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { ProjectPanel } from '../../contracts/index.ts'
import { FindTasksForPanel } from '../../application/task-panels.ts'

export function registerTaskPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ProjectPanel, {
    id: 'task-project-panel',
    title: 'Görevler',
    template: 'project::tasks/_panel',
    permission: 'project.task.read',
    async load(input, ctx) {
      const value = input.projectId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTasksForPanel, { field: 'projectId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
