/** Proje masrafları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { ProjectPanel } from '../../contracts/index.ts'
import { FindExpensesForPanel } from '../../application/expense-panels.ts'

export function registerExpensePanels(extensions: ExtensionRegistry): void {
  extensions.panel(ProjectPanel, {
    id: 'expense-project-panel',
    title: 'Masraflar',
    template: 'project::expenses/_panel',
    permission: 'project.expense.read',
    async load(input, ctx) {
      const value = input.projectId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindExpensesForPanel, { field: 'projectId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
