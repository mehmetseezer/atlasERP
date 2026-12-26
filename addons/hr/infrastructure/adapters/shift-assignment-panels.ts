/** Vardiya atamaları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EmployeePanel } from '../../contracts/index.ts'
import { FindShiftAssignmentsForPanel } from '../../application/shift-assignment-panels.ts'

export function registerShiftAssignmentPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EmployeePanel, {
    id: 'shift-assignment-employee-panel',
    title: 'Vardiyalar',
    template: 'hr::shift-assignments/_panel',
    permission: 'hr.shift-assignment.read',
    async load(input, ctx) {
      const value = input.employeeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindShiftAssignmentsForPanel, { field: 'employeeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
