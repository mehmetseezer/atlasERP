/** Masraf talepleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EmployeePanel } from '../../contracts/index.ts'
import { FindExpensesForPanel } from '../../application/expense-panels.ts'

export function registerExpensePanels(extensions: ExtensionRegistry): void {
  extensions.panel(EmployeePanel, {
    id: 'expense-employee-panel',
    title: 'Masraf talepleri',
    template: 'hr::expenses/_panel',
    permission: 'hr.expense.read',
    async load(input, ctx) {
      const value = input.employeeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindExpensesForPanel, { field: 'employeeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
