/** Sürücü atamaları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { DriverPanel, VehiclePanel } from '../../contracts/index.ts'
import { FindAssignmentsForPanel } from '../../application/assignment-panels.ts'

export function registerAssignmentPanels(extensions: ExtensionRegistry): void {
  extensions.panel(VehiclePanel, {
    id: 'assignment-vehicle-panel',
    title: 'Sürücü atamaları',
    template: 'fleet::assignments/_panel',
    permission: 'fleet.assignment.read',
    async load(input, ctx) {
      const value = input.vehicleId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindAssignmentsForPanel, { field: 'vehicleId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(DriverPanel, {
    id: 'assignment-driver-panel',
    title: 'Sürücü atamaları',
    template: 'fleet::assignments/_panel',
    permission: 'fleet.assignment.read',
    async load(input, ctx) {
      const value = input.driverId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindAssignmentsForPanel, { field: 'driverId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
