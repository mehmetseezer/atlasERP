/** İstihdam dönemleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EmployeePanel } from '../../contracts/index.ts'
import { FindEmploymentsForPanel } from '../../application/employment-panels.ts'

export function registerEmploymentPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EmployeePanel, {
    id: 'employment-employee-panel',
    title: 'İstihdam dönemleri',
    template: 'hr::employments/_panel',
    permission: 'hr.employment.read',
    async load(input, ctx) {
      const value = input.employeeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindEmploymentsForPanel, { field: 'employeeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
