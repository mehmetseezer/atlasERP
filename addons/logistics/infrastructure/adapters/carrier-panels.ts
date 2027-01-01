/** Nakliyeciler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { PartnerPanel as ContactsPartnerPanel } from '@atlas/addon-contacts/contracts'
import { FindCarriersForPanel } from '../../application/carrier-panels.ts'

export function registerCarrierPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ContactsPartnerPanel, {
    id: 'carrier-partner-panel',
    title: 'Nakliyeci kaydı',
    template: 'logistics::carriers/_panel',
    permission: 'logistics.carrier.read',
    async load(input, ctx) {
      const value = input.partnerId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindCarriersForPanel, { field: 'partnerId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
