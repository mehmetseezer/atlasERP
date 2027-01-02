/** Hasar ve eksik mal: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { OrderPanel } from '../../contracts/index.ts'
import { FindClaimsForPanel } from '../../application/claim-panels.ts'

export function registerClaimPanels(extensions: ExtensionRegistry): void {
  extensions.panel(OrderPanel, {
    id: 'claim-order-panel',
    title: 'Hasar ve eksik mal',
    template: 'logistics::claims/_panel',
    permission: 'logistics.claim.read',
    async load(input, ctx) {
      const value = input.orderId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindClaimsForPanel, { field: 'orderId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
