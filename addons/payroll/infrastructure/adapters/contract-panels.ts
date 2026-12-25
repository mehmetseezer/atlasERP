/** Ücret tanımları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EmployeePanel as HrEmployeePanel } from '@atlas/addon-hr/contracts'
import { FindContractsForPanel } from '../../application/contract-panels.ts'

export function registerContractPanels(extensions: ExtensionRegistry): void {
  extensions.panel(HrEmployeePanel, {
    id: 'contract-employee-panel',
    title: 'Ücret bilgisi',
    template: 'payroll::contracts/_panel',
    permission: 'payroll.contract.read',
    async load(input, ctx) {
      const value = input.employeeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindContractsForPanel, { field: 'employeeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
