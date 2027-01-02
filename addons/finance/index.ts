/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { financeTables } from './infrastructure/tables.ts'
import { contactsPartners, registerPartnerChecks } from './infrastructure/adapters/contacts.ts'
import { productCatalog } from './infrastructure/adapters/product.ts'
import { baseApprovals, baseReferences } from './infrastructure/adapters/base.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerSubscribers } from './infrastructure/messaging/subscribers.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import {
  BALANCE_LETTER_SEQUENCE,
  CASH_ENTRY_SEQUENCE,
  FX_DIFFERENCE_SEQUENCE,
  FX_REVALUATION_SEQUENCE,
  INSTRUMENT_SLIP_SEQUENCE,
  INVOICE_RESOURCE,
  PAYMENT_RUN_SEQUENCE,
  PAYMENT_SEQUENCES,
  SEQUENCES,
  type FinanceDeps,
} from './application/deps.ts'
import { invoiceCommandHandlers, invoiceQueryHandlers } from './application/invoices.ts'
import { agingQueryHandlers } from './application/aging.ts'
import { ledgerQueryHandlers } from './application/ledger.ts'
import { accountCommandHandlers, accountQueryHandlers } from './application/accounts.ts'
import { cashEntryCommandHandlers, cashEntryQueryHandlers } from './application/cash-entries.ts'
import { paymentCommandHandlers, paymentQueryHandlers } from './application/payments.ts'
import { paymentRequestCommandHandlers, paymentRequestQueryHandlers } from './application/payment-requests.ts'
import { settlementCommandHandlers, settlementQueryHandlers } from './application/settlement.ts'
import { settingsHandlers } from './application/settings.ts'
import { cashReportCommandHandlers, cashReportQueryHandlers } from './application/cash-report.ts'
import { instrumentQueryHandlers } from './application/instruments.ts'
import { instrumentReminderHandlers, instrumentReminders } from './application/instrument-reminders.ts'
import { instrumentSlipCommandHandlers, instrumentSlipQueryHandlers } from './application/instrument-slips.ts'
import { reportQueryHandlers } from './application/reports.ts'
import {
  CanCancelInvoice,
  CanPostInvoice,
  CanPostOnDate,
  InvoiceNumbering,
  InvoicePanel,
  UninvoicedDispatches,
} from './contracts/index.ts'
import { bankRuleCommandHandlers, bankRuleQueryHandlers } from './application/bank-rules.ts'
import { bankStatementCommandHandlers, bankStatementQueryHandlers } from './application/bank-statements.ts'
import { fxDifferenceCommandHandlers, fxDifferenceQueryHandlers } from './application/fx-differences.ts'
import { fxRevaluationCommandHandlers, fxRevaluationQueryHandlers } from './application/fx-revaluation.ts'
import { paymentRunCommandHandlers, paymentRunQueryHandlers } from './application/payment-runs.ts'
import { cashFlowQueryHandlers } from './application/cash-flow.ts'
import { balanceLetterCommandHandlers, balanceLetterQueryHandlers } from './application/balance-letters.ts'
import { collectionCommandHandlers, collectionQueryHandlers } from './application/collections.ts'
import { paymentReminderCommandHandlers, paymentReminderQueryHandlers } from './application/payment-reminder.ts'
import { monthEndHandlers } from './application/month-end.ts'
import { payableCommandHandlers, payableQueryHandlers } from './application/payables.ts'
import { plannedPaymentCommandHandlers, plannedPaymentQueryHandlers } from './application/planned-payments.ts'
import { financeReminderHandlers, financeReminders } from './application/daily-reminders.ts'
// atlas:imports

let queries: QueryBus | undefined
let commands: CommandBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    const bus = () => {
      if (!queries) throw new Error('finance modülü henüz hazır değil')
      return queries
    }
    const commandBus = () => {
      if (!commands) throw new Error('finance modülü henüz hazır değil')
      return commands
    }
    const deps: FinanceDeps = {
      t: financeTables(ctx.data),
      partners: contactsPartners(bus, commandBus),
      products: productCatalog(bus),
      refs: baseReferences(bus),
      approvals: baseApprovals(commandBus),
      modules: { has: (id) => available?.(id) ?? false },
    }
    registerPermissions(ctx.permissions)
    for (const point of [CanPostOnDate, CanPostInvoice, CanCancelInvoice, InvoiceNumbering, InvoicePanel, UninvoicedDispatches])
      ctx.extensions.declare(point)
    registerPartnerChecks(ctx.extensions, deps.t)
    registerPublishers(ctx.events.publish)
    registerSubscribers(ctx.events.subscribe)
    ctx.customFields.target({ type: INVOICE_RESOURCE, label: 'Fatura' })
    for (const s of [...Object.values(SEQUENCES), ...Object.values(PAYMENT_SEQUENCES), CASH_ENTRY_SEQUENCE, INSTRUMENT_SLIP_SEQUENCE, FX_DIFFERENCE_SEQUENCE, FX_REVALUATION_SEQUENCE, PAYMENT_RUN_SEQUENCE, BALANCE_LETTER_SEQUENCE])
      ctx.sequences.define(s)
    const settings = settingsHandlers(deps)
    const cashEntries = cashEntryCommandHandlers(deps)
    const [createEntry, , postEntry] = cashEntries
    const commandHandlers: unknown[] = [
      ...invoiceCommandHandlers(deps),
      ...accountCommandHandlers(deps),
      ...cashEntries,
      ...paymentRequestCommandHandlers(deps, { create: createEntry, post: postEntry }),
      ...paymentCommandHandlers(deps),
      ...settlementCommandHandlers(deps),
      ...settings.commands,
      ...cashReportCommandHandlers(deps),
      ...instrumentSlipCommandHandlers(deps),
      ...instrumentReminderHandlers(deps),
      ...bankStatementCommandHandlers(deps, { create: createEntry, post: postEntry }),
      ...bankRuleCommandHandlers(deps),
      ...fxDifferenceCommandHandlers(deps),
      ...fxRevaluationCommandHandlers(deps),
      ...paymentRunCommandHandlers(deps),
      ...balanceLetterCommandHandlers(deps),
      ...collectionCommandHandlers(deps),
      ...paymentReminderCommandHandlers(deps),
      ...payableCommandHandlers(deps),
      ...plannedPaymentCommandHandlers(deps, { create: createEntry, post: postEntry }),
      ...financeReminderHandlers(deps),
      // atlas:commands
    ]
    const queryHandlers: unknown[] = [
      ...invoiceQueryHandlers(deps),
      ...ledgerQueryHandlers(deps),
      ...agingQueryHandlers(deps),
      ...accountQueryHandlers(deps),
      ...cashEntryQueryHandlers(deps),
      ...paymentQueryHandlers(deps),
      ...paymentRequestQueryHandlers(deps),
      ...settlementQueryHandlers(deps),
      ...settings.queries,
      ...reportQueryHandlers(deps),
      ...cashReportQueryHandlers(deps),
      ...instrumentQueryHandlers(deps),
      ...instrumentSlipQueryHandlers(deps),
      ...bankStatementQueryHandlers(deps),
      ...bankRuleQueryHandlers(deps),
      ...fxDifferenceQueryHandlers(deps),
      ...fxRevaluationQueryHandlers(deps),
      ...paymentRunQueryHandlers(deps),
      ...cashFlowQueryHandlers(deps),
      ...balanceLetterQueryHandlers(deps),
      ...collectionQueryHandlers(deps),
      ...paymentReminderQueryHandlers(deps),
      ...payableQueryHandlers(deps),
      ...monthEndHandlers(deps),
      ...plannedPaymentQueryHandlers(deps),
      // atlas:queries
    ]
    for (const handler of commandHandlers) ctx.commands.register(handler as never)
    for (const handler of queryHandlers) ctx.queries.register(handler as never)
    ctx.jobs.register(instrumentReminders.job as never)
    ctx.jobs.schedule(instrumentReminders.schedule(process.env.ATLAS_FINANCE_INSTRUMENT_REMINDERS_CRON || '0 8 * * *'))
    ctx.jobs.register(financeReminders.job as never)
    ctx.jobs.schedule(financeReminders.schedule(process.env.ATLAS_FINANCE_REMINDERS_CRON || '0 8 * * *'))
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queries = ctx.queries
    commands = ctx.commands
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('finance modülü hazır')
  },
})
