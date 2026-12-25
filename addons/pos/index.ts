/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type QueryBus } from '@atlas/sdk'
import { posTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { storeCommandHandlers, storeQueryHandlers } from './application/store.ts'
import { storeRefs } from './infrastructure/adapters/store-refs.ts'
import { storeLinkQueryHandlers } from './application/store-links.ts'
import { storeLinks } from './infrastructure/adapters/store-links.ts'
import { StorePanel } from './contracts/store.ts'
import { cashierCommandHandlers, cashierQueryHandlers } from './application/cashier.ts'
import { cashierRefs } from './infrastructure/adapters/cashier-refs.ts'
import { cashierLinkQueryHandlers } from './application/cashier-links.ts'
import { cashierLinks } from './infrastructure/adapters/cashier-links.ts'
import { cashierPanelQueryHandlers } from './application/cashier-panels.ts'
import { registerCashierPanels } from './infrastructure/adapters/cashier-panels.ts'
import { registerCommandHandlers, registerQueryHandlers } from './application/register.ts'
import { registerRefs } from './infrastructure/adapters/register-refs.ts'
import { registerPanelQueryHandlers } from './application/register-panels.ts'
import { registerRegisterPanels } from './infrastructure/adapters/register-panels.ts'
import { giftCardCommandHandlers, giftCardQueryHandlers } from './application/gift-card.ts'
import { ShiftSequence, shiftCommandHandlers, shiftQueryHandlers } from './application/shift.ts'
import { shiftRefs } from './infrastructure/adapters/shift-refs.ts'
import { shiftTeams } from './infrastructure/adapters/shift-teams.ts'
import { shiftLinkQueryHandlers } from './application/shift-links.ts'
import { shiftLinks } from './infrastructure/adapters/shift-links.ts'
import { shiftReportQueryHandlers } from './application/shift-reports.ts'
import { shiftExtraQueryHandlers } from './application/shift-extras.ts'
import { ReceiptSequence, receiptCommandHandlers, receiptQueryHandlers } from './application/receipt.ts'
import { receiptRefs } from './infrastructure/adapters/receipt-refs.ts'
import { receiptTeams } from './infrastructure/adapters/receipt-teams.ts'
import { receiptLinkQueryHandlers } from './application/receipt-links.ts'
import { receiptLinks } from './infrastructure/adapters/receipt-links.ts'
import { receiptPanelQueryHandlers } from './application/receipt-panels.ts'
import { registerReceiptPanels } from './infrastructure/adapters/receipt-panels.ts'
import { receiptReportQueryHandlers } from './application/receipt-reports.ts'
import { receiptExtraQueryHandlers } from './application/receipt-extras.ts'
// atlas:imports

let queryBus: QueryBus | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('pos modülü henüz hazır değil')
      return queryBus
    }
    const t = posTables(ctx.data)
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...storeCommandHandlers(t.stores, storeRefs(bus)),
      ...cashierCommandHandlers(t.cashiers, cashierRefs(t, bus)),
      ...registerCommandHandlers(t.registers, registerRefs(t)),
      ...giftCardCommandHandlers(t.giftCards),
      ...shiftCommandHandlers(t.shifts, shiftRefs(t, bus), shiftTeams(t)),
      ...receiptCommandHandlers(t.receipts, receiptRefs(t, bus), receiptTeams(t)),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
      ...storeQueryHandlers(t.stores),
      ...storeLinkQueryHandlers(storeLinks(bus)),
      ...cashierQueryHandlers(t.cashiers),
      ...cashierLinkQueryHandlers(cashierLinks(bus)),
      ...cashierPanelQueryHandlers(t.cashiers),
      ...registerQueryHandlers(t.registers),
      ...registerPanelQueryHandlers(t.registers),
      ...giftCardQueryHandlers(t.giftCards),
      ...shiftQueryHandlers(t.shifts, shiftTeams(t)),
      ...shiftLinkQueryHandlers(shiftLinks(bus)),
      ...shiftReportQueryHandlers(t.shifts, shiftTeams(t)),
      ...shiftExtraQueryHandlers(t.shifts, shiftTeams(t)),
      ...receiptQueryHandlers(t.receipts, receiptTeams(t)),
      ...receiptLinkQueryHandlers(receiptLinks(bus)),
      ...receiptPanelQueryHandlers(t.receipts, receiptTeams(t)),
      ...receiptReportQueryHandlers(t.receipts, receiptTeams(t)),
      ...receiptExtraQueryHandlers(t.receipts, receiptTeams(t)),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.extensions.declare(StorePanel)
    registerCashierPanels(ctx.extensions)
    registerRegisterPanels(ctx.extensions)
    ctx.sequences.define(ShiftSequence)
    ctx.sequences.define(ReceiptSequence)
    registerReceiptPanels(ctx.extensions)
    ctx.customFields.target({ type: 'pos.receipt', label: 'Fiş' })
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    void t
  },
  boot(ctx) {
    queryBus = ctx.queries
    ctx.logger.info('pos modülü hazır')
  },
})
