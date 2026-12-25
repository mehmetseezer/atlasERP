/** İzin talepleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EmployeePanel } from '../../contracts/index.ts'
import { FindLeaveRequestsForPanel } from '../../application/leave-request-panels.ts'

export function registerLeaveRequestPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EmployeePanel, {
    id: 'leave-request-employee-panel',
    title: 'İzin talepleri',
    template: 'hr::leave-requests/_panel',
    permission: 'hr.leave-request.read',
    async load(input, ctx) {
      const value = input.employeeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindLeaveRequestsForPanel, { field: 'employeeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
