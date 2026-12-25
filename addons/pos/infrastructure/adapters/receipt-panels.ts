/** Fişler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { PartnerPanel as ContactsPartnerPanel } from '@atlas/addon-contacts/contracts'
import { FindReceiptsForPanel } from '../../application/receipt-panels.ts'

export function registerReceiptPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ContactsPartnerPanel, {
    id: 'receipt-partner-panel',
    title: 'Perakende fişleri',
    template: 'pos::receipts/_panel',
    permission: 'pos.receipt.read',
    async load(input, ctx) {
      const value = input.partnerId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindReceiptsForPanel, { field: 'partnerId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
