/** Nakliyeci teklifleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { CarrierPanel, OrderPanel } from '../../contracts/index.ts'
import { FindOffersForPanel } from '../../application/offer-panels.ts'

export function registerOfferPanels(extensions: ExtensionRegistry): void {
  extensions.panel(OrderPanel, {
    id: 'offer-order-panel',
    title: 'Nakliyeci teklifleri',
    template: 'logistics::offers/_panel',
    permission: 'logistics.offer.read',
    async load(input, ctx) {
      const value = input.orderId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindOffersForPanel, { field: 'orderId', value })
      return rows.length ? { rows } : undefined
    },
  })
  extensions.panel(CarrierPanel, {
    id: 'offer-carrier-panel',
    title: 'Verdiği teklifler',
    template: 'logistics::offers/_panel',
    permission: 'logistics.offer.read',
    async load(input, ctx) {
      const value = input.carrierId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindOffersForPanel, { field: 'carrierId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
