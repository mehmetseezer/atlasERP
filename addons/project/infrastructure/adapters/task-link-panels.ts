/** Görev bağımlılıkları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { TaskPanel } from '../../contracts/index.ts'
import { FindTaskLinksForPanel } from '../../application/task-link-panels.ts'

export function registerTaskLinkPanels(extensions: ExtensionRegistry): void {
  extensions.panel(TaskPanel, {
    id: 'task-link-task-panel',
    title: 'Öncül görevler',
    template: 'project::task-links/_panel',
    permission: 'project.task-link.read',
    async load(input, ctx) {
      const value = input.taskId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTaskLinksForPanel, { field: 'toTaskId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
