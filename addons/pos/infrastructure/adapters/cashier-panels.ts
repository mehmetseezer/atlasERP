/** Kasiyer yetkileri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { StorePanel } from '../../contracts/index.ts'
import { FindCashiersForPanel } from '../../application/cashier-panels.ts'

export function registerCashierPanels(extensions: ExtensionRegistry): void {
  extensions.panel(StorePanel, {
    id: 'cashier-store-panel',
    title: 'Kasiyerler',
    template: 'pos::cashiers/_panel',
    permission: 'pos.cashier.read',
    async load(input, ctx) {
      const value = input.storeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindCashiersForPanel, { field: 'storeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
