/** Kasalar ve ÖKC: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { StorePanel } from '../../contracts/index.ts'
import { FindRegistersForPanel } from '../../application/register-panels.ts'

export function registerRegisterPanels(extensions: ExtensionRegistry): void {
  extensions.panel(StorePanel, {
    id: 'register-store-panel',
    title: 'Kasalar',
    template: 'pos::registers/_panel',
    permission: 'pos.register.read',
    async load(input, ctx) {
      const value = input.storeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindRegistersForPanel, { field: 'storeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
