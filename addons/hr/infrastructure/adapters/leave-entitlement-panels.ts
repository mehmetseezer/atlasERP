/** İzin hak edişleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EmployeePanel } from '../../contracts/index.ts'
import { FindLeaveEntitlementsForPanel } from '../../application/leave-entitlement-panels.ts'

export function registerLeaveEntitlementPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EmployeePanel, {
    id: 'leave-entitlement-employee-panel',
    title: 'İzin hak edişleri',
    template: 'hr::leave-entitlements/_panel',
    permission: 'hr.leave-entitlement.read',
    async load(input, ctx) {
      const value = input.employeeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindLeaveEntitlementsForPanel, { field: 'employeeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
