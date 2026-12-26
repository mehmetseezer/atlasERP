/** Zimmetler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EmployeePanel } from '../../contracts/index.ts'
import { FindAssetIssuesForPanel } from '../../application/asset-issue-panels.ts'

export function registerAssetIssuePanels(extensions: ExtensionRegistry): void {
  extensions.panel(EmployeePanel, {
    id: 'asset-issue-employee-panel',
    title: 'Zimmetler',
    template: 'hr::asset-issues/_panel',
    permission: 'hr.asset-issue.read',
    async load(input, ctx) {
      const value = input.employeeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindAssetIssuesForPanel, { field: 'employeeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
