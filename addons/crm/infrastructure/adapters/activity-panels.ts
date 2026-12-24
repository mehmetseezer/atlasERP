/** Aktiviteler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { OpportunityPanel } from '../../contracts/index.ts'
import { FindActivitiesForPanel } from '../../application/activity-panels.ts'

export function registerActivityPanels(extensions: ExtensionRegistry): void {
  extensions.panel(OpportunityPanel, {
    id: 'activity-opportunity-panel',
    title: 'Aktiviteler',
    template: 'crm::activities/_panel',
    permission: 'crm.activity.read',
    async load(input, ctx) {
      const value = input.opportunityId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindActivitiesForPanel, { field: 'opportunityId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
