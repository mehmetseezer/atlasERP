/** Taşıma işleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { PartnerPanel as ContactsPartnerPanel } from '@atlas/addon-contacts/contracts'
import { TripPanel } from '../../contracts/index.ts'
import { FindOrdersForPanel } from '../../application/order-panels.ts'

export function registerOrderPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ContactsPartnerPanel, {
    id: 'order-partner-panel',
    title: 'Taşıma işleri',
    template: 'logistics::orders/_panel',
    permission: 'logistics.order.read',
    async load(input, ctx) {
      const value = input.partnerId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindOrdersForPanel, { field: 'customerId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(TripPanel, {
    id: 'order-trip-panel',
    title: 'Taşınan işler',
    template: 'logistics::orders/_panel',
    permission: 'logistics.order.read',
    async load(input, ctx) {
      const value = input.tripId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindOrdersForPanel, { field: 'tripId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
