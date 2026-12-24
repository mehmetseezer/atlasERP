/** Fırsatlar: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { PartnerPanel as ContactsPartnerPanel } from '@atlas/addon-contacts/contracts'
import { FindOpportunitiesForPanel } from '../../application/opportunity-panels.ts'

export function registerOpportunityPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ContactsPartnerPanel, {
    id: 'opportunity-partner-panel',
    title: 'Fırsatlar',
    template: 'crm::opportunities/_panel',
    permission: 'crm.opportunity.read',
    async load(input, ctx) {
      const value = input.partnerId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindOpportunitiesForPanel, { field: 'partnerId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
