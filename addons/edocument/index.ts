/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { edocumentTables } from './infrastructure/tables.ts'
import { baseInboxReferences, baseReferences } from './infrastructure/adapters/base.ts'
import { contactsInboxPartners, contactsReceivers } from './infrastructure/adapters/contacts.ts'
import {
  financeBills,
  financeInvoices,
  registerCancelCheck,
  registerInvoiceNumbering,
  registerInvoicePanel,
} from './infrastructure/adapters/finance.ts'
import { productCatalog } from './infrastructure/adapters/product.ts'
import { registerTransferPanel, stockDocuments } from './infrastructure/adapters/stock.ts'
import { registerPublishers } from './infrastructure/messaging/publishers.ts'
import { registerSubscribers } from './infrastructure/messaging/subscribers.ts'
import { testProvider } from './infrastructure/providers/test-provider.ts'
import { validateUbl } from './infrastructure/ubl-tr/validator.ts'
import { EDocumentIntegrators } from './contracts/index.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { despatchPanel, documentPanel } from './presentation/panels.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import {
  CANCEL_DAYS_PARAMETER,
  DESPATCH_RESPONSE_DAYS_PARAMETER,
  INVOICE_RESPONSE_DAYS_PARAMETER,
  type EDocumentDeps,
} from './application/deps.ts'
import { despatchHandlers } from './application/despatch.ts'
import { documentHandlers } from './application/documents.ts'
import { retailHandlers } from './application/retail.ts'
import { inboxConvertHandlers } from './application/inbox-convert.ts'
import { inboxHandlers } from './application/inbox.ts'
import { jobHandlers } from './application/jobs.ts'
import { seriesHandlers } from './application/series.ts'
import { providerHandlers } from './application/providers.ts'
import { settingsHandlers } from './application/settings.ts'
import { taxpayerHandlers } from './application/taxpayers.ts'
import { workHandlers } from './application/work.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    const bus = () => {
      if (!queryBus) throw new Error('edocument modülü henüz hazır değil')
      return queryBus
    }
    const commandsBus = () => {
      if (!commandBus) throw new Error('edocument modülü henüz hazır değil')
      return commandBus
    }
    const deps: EDocumentDeps = {
      t: edocumentTables(ctx.data),
      invoices: financeInvoices(bus),
      receivers: contactsReceivers(bus),
      refs: baseReferences(bus),
      validateXml: validateUbl,
      inboxPartners: contactsInboxPartners(bus, commandsBus),
      inboxRefs: baseInboxReferences(bus),
      bills: financeBills(bus, commandsBus),
      stock: stockDocuments(bus, commandsBus, () => available?.('stock') ?? false),
      catalog: productCatalog(bus, () => available?.('product') ?? false),
    }
    registerPermissions(ctx.permissions)
    ctx.parameters.define({
      key: CANCEL_DAYS_PARAMETER,
      type: 'integer',
      label: 'e-Arşiv fatura iptal süresi (düzenleme tarihinden itibaren gün)',
      defaults: [{ from: '2020-01-01', value: 8 }],
    })
    ctx.parameters.define({
      key: INVOICE_RESPONSE_DAYS_PARAMETER,
      type: 'integer',
      label: 'Gelen ticari faturaya yanıt süresi (alındığı tarihten itibaren gün)',
      defaults: [{ from: '2020-01-01', value: 8 }],
    })
    ctx.parameters.define({
      key: DESPATCH_RESPONSE_DAYS_PARAMETER,
      type: 'integer',
      label: 'Gelen e-İrsaliyeye yanıt süresi (alındığı tarihten itibaren gün)',
      defaults: [{ from: '2020-01-01', value: 7 }],
    })
    ctx.extensions.declare(EDocumentIntegrators)
    ctx.extensions.provide(EDocumentIntegrators, () => [testProvider])
    registerInvoiceNumbering(ctx.extensions, commandsBus)
    registerCancelCheck(ctx.extensions)
    registerInvoicePanel(ctx.extensions, documentPanel)
    registerTransferPanel(ctx.extensions, despatchPanel)
    registerPublishers(ctx.events.publish)
    registerSubscribers(ctx.events.subscribe)
    const documents = documentHandlers(deps)
    const retail = retailHandlers(deps, documents.lifecycle)
    const despatch = despatchHandlers(deps, documents.lifecycle)
    const inbox = inboxHandlers(deps)
    const inboxConvert = inboxConvertHandlers(deps)
    const series = seriesHandlers(deps)
    const settings = settingsHandlers(deps)
    const providers = providerHandlers(deps)
    const taxpayers = taxpayerHandlers(deps)
    const background = jobHandlers(deps)
    for (const job of background.jobs) ctx.jobs.register(job as never)
    for (const schedule of background.schedules({
      poll: process.env.ATLAS_EDOCUMENT_POLL_CRON || '*/5 * * * *',
      inbox: process.env.ATLAS_EDOCUMENT_INBOX_CRON || '*/15 * * * *',
      refresh: process.env.ATLAS_EDOCUMENT_TAXPAYER_CRON || '20 * * * *',
    }))
      ctx.jobs.schedule(schedule)
    const commands: unknown[] = [
      ...documents.commands,
      ...retail.commands,
      ...despatch.commands,
      ...inbox.commands,
      ...inboxConvert.commands,
      ...series.commands,
      ...settings.commands,
      ...providers.commands,
      ...taxpayers.commands,
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...documents.queries,
      ...workHandlers(deps).queries,
      ...inbox.queries,
      ...inboxConvert.queries,
      ...series.queries,
      ...settings.queries,
      ...providers.queries,
      ...taxpayers.queries,
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queryBus = ctx.queries
    commandBus = ctx.commands
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('edocument modülü hazır')
  },
})
