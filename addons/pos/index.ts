/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule } from '@atlas/sdk'
import { posTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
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
import { ShiftSequence, shiftQueryHandlers } from './application/shift.ts'
import { shiftTeams } from './infrastructure/adapters/shift-teams.ts'
import { shiftReportQueryHandlers } from './application/shift-reports.ts'
import { shiftExtraQueryHandlers } from './application/shift-extras.ts'
import { ReceiptSequence, receiptCommandHandlers, receiptQueryHandlers } from './application/receipt.ts'
import { receiptTeams } from './infrastructure/adapters/receipt-teams.ts'
import { receiptPanelQueryHandlers } from './application/receipt-panels.ts'
import { registerReceiptPanels } from './infrastructure/adapters/receipt-panels.ts'
import { receiptReportQueryHandlers } from './application/receipt-reports.ts'
import { receiptExtraQueryHandlers } from './application/receipt-extras.ts'
import { EcrProviders, ReceiptPaidV1, ShiftClosedV1, parseReceiptPaidV1, parseShiftClosedV1 } from './contracts/index.ts'
import { posServices, type Buses } from './infrastructure/adapters/services.ts'
import { testEcr } from './infrastructure/providers/test-ecr.ts'
import { accessCommandHandlers } from './application/access.ts'
import { ecrQueryHandlers } from './application/checkout.ts'
import { INVOICE_LIMIT_PARAMETER } from './application/deps.ts'
import { detailQueryHandlers } from './application/details.ts'
import { giftCardSaleHandlers } from './application/gift-cards.ts'
import { postingHandlers } from './application/posting.ts'
import { cashierRules, registerRules, storeRules } from './application/record-rules.ts'
import { listNames } from './application/names.ts'
import { reportQueryHandlers } from './application/reports.ts'
import { returnHandlers } from './application/returns.ts'
import { saleCommandHandlers } from './application/sale.ts'
import { shiftOperationHandlers } from './application/shift-operations.ts'
import { terminalQueryHandlers } from './application/terminal-queries.ts'
// atlas:imports

let buses: Buses | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const ready = () => {
      if (!buses) throw new Error('pos modülü henüz hazır değil')
      return buses
    }
    const bus = () => ready().queries
    const t = posTables(ctx.data)
    const deps = { t, s: posServices(ready) }
    const giftCardSale = giftCardSaleHandlers(deps)
    const returns = returnHandlers(deps)
    const posting = postingHandlers(deps)
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...storeCommandHandlers(t.stores, storeRefs(bus), storeRules(deps)),
      ...cashierCommandHandlers(t.cashiers, cashierRefs(t, bus), cashierRules(deps)),
      ...registerCommandHandlers(t.registers, registerRefs(t), registerRules(deps)),
      ...giftCardCommandHandlers(t.giftCards),
      ...receiptCommandHandlers(t.receipts, receiptTeams(t)),
      ...accessCommandHandlers(deps),
      ...saleCommandHandlers(deps),
      ...giftCardSale.commands,
      ...returns.commands,
      ...shiftOperationHandlers(deps),
      ...posting.commands,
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
      ...shiftReportQueryHandlers(t.shifts, shiftTeams(t)),
      ...shiftExtraQueryHandlers(t.shifts, shiftTeams(t)),
      ...receiptQueryHandlers(t.receipts, t.shifts, receiptTeams(t)),
      ...receiptPanelQueryHandlers(t.receipts, receiptTeams(t)),
      ...receiptReportQueryHandlers(t.receipts, receiptTeams(t)),
      ...receiptExtraQueryHandlers(t.receipts, receiptTeams(t)),
      ...ecrQueryHandlers(),
      ...terminalQueryHandlers(deps),
      ...giftCardSale.queries,
      ...returns.queries,
      ...detailQueryHandlers(deps, receiptTeams(t)),
      listNames(deps),
      ...reportQueryHandlers(deps, receiptTeams(t)),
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
    ctx.extensions.declare(EcrProviders)
    ctx.extensions.provide(EcrProviders, () => [testEcr])
    ctx.parameters.define({
      key: INVOICE_LIMIT_PARAMETER,
      type: 'integer',
      label: 'Perakendede fatura düzenleme sınırı (KDV dahil, TL)',
      defaults: [{ from: '2026-01-01', value: 12_000 }],
    })
    ctx.events.publish.register({ event: ReceiptPaidV1, validate: parseReceiptPaidV1 })
    ctx.events.publish.register({ event: ShiftClosedV1, validate: parseShiftClosedV1 })
    ctx.jobs.register(posting.job as never)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    buses = { queries: ctx.queries, commands: ctx.commands, ready: (id) => ctx.isModuleAvailable(id) }
    ctx.logger.info('pos modülü hazır')
  },
})
