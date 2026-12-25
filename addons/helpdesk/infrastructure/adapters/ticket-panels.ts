/** Biletler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { PartnerPanel as ContactsPartnerPanel } from '@atlas/addon-contacts/contracts'
import { FindTicketsForPanel } from '../../application/ticket-panels.ts'

export function registerTicketPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ContactsPartnerPanel, {
    id: 'ticket-partner-panel',
    title: 'Destek biletleri',
    template: 'helpdesk::tickets/_panel',
    permission: 'helpdesk.ticket.read',
    async load(input, ctx) {
      const value = input.partnerId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTicketsForPanel, { field: 'partnerId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
