/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { assetsTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { assetClassCommandHandlers, assetClassQueryHandlers } from './application/asset-class.ts'
import { assetClassExtraQueryHandlers } from './application/asset-class-extras.ts'
import { locationCommandHandlers, locationQueryHandlers } from './application/location.ts'
import { assetCommandHandlers, assetQueryHandlers } from './application/asset.ts'
import { assetRefs } from './infrastructure/adapters/asset-refs.ts'
import { assetLinkQueryHandlers } from './application/asset-links.ts'
import { assetLinks } from './infrastructure/adapters/asset-links.ts'
import { assetReportQueryHandlers } from './application/asset-reports.ts'
import { AssetPanel } from './contracts/asset.ts'
import { CanPostAssetOnDate, DepreciationRunPanel, DisposalPanel } from './contracts/extensions.ts'
import { AssetInServiceV1, parseAssetInServiceV1 } from './contracts/events/asset-in-service.v1.ts'
import { assetExtraQueryHandlers } from './application/asset-extras.ts'
import { DepreciationRunSequence, depreciationRunCommandHandlers, depreciationRunQueryHandlers } from './application/depreciation-run.ts'
import { depreciationRunExtraQueryHandlers } from './application/depreciation-run-extras.ts'
import { DisposalSequence, disposalCommandHandlers, disposalQueryHandlers } from './application/disposal.ts'
import { disposalRefs } from './infrastructure/adapters/disposal-refs.ts'
import { disposalLinkQueryHandlers } from './application/disposal-links.ts'
import { disposalLinks } from './infrastructure/adapters/disposal-links.ts'
import { disposalReportQueryHandlers } from './application/disposal-reports.ts'
import { disposalExtraQueryHandlers } from './application/disposal-extras.ts'
import { pendingAcquisitionCommandHandlers, pendingAcquisitionQueryHandlers } from './application/pending-acquisition.ts'
import { pendingAcquisitionRefs } from './infrastructure/adapters/pending-acquisition-refs.ts'
import { pendingAcquisitionLinkQueryHandlers } from './application/pending-acquisition-links.ts'
import { pendingAcquisitionLinks } from './infrastructure/adapters/pending-acquisition-links.ts'
import { pendingAcquisitionExtraQueryHandlers } from './application/pending-acquisition-extras.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { overviewPageQueryHandler } from './infrastructure/adapters/overview-page.ts'
import { scheduleQueryHandlers } from './application/schedule.ts'
import { acquisitionCards } from './infrastructure/adapters/acquisition-cards.ts'
import { disposalLookupsHandler, openSaleInvoice } from './infrastructure/adapters/disposal-invoice.ts'
import { registerFinanceEvents } from './infrastructure/adapters/finance-events.ts'
import { DepreciationPostedV1, parseDepreciationPostedV1 } from './contracts/events/depreciation-posted.v1.ts'
import { DisposedV1, parseDisposedV1 } from './contracts/events/disposed.v1.ts'
import { ImprovementSequence, improvementCommandHandlers, improvementQueryHandlers } from './application/improvement.ts'
import { improvementRefs } from './infrastructure/adapters/improvement-refs.ts'
import { improvementLinkQueryHandlers } from './application/improvement-links.ts'
import { improvementLinks } from './infrastructure/adapters/improvement-links.ts'
import { improvementReportQueryHandlers } from './application/improvement-reports.ts'
import { improvementExtraQueryHandlers } from './application/improvement-extras.ts'
import { RevaluationSequence, revaluationCommandHandlers, revaluationQueryHandlers } from './application/revaluation.ts'
import { revaluationRefs } from './infrastructure/adapters/revaluation-refs.ts'
import { RevaluationPanel } from './contracts/revaluation.ts'
import { revaluationExtraQueryHandlers } from './application/revaluation-extras.ts'
import { TransferSequence, transferCommandHandlers, transferQueryHandlers } from './application/transfer.ts'
import { transferRefs } from './infrastructure/adapters/transfer-refs.ts'
import { transferLineRefs } from './infrastructure/adapters/transfer-line-refs.ts'
import { transferLinkQueryHandlers } from './application/transfer-links.ts'
import { transferLinks } from './infrastructure/adapters/transfer-links.ts'
import { transferExtraQueryHandlers } from './application/transfer-extras.ts'
import { CountSequence, countCommandHandlers, countQueryHandlers } from './application/count.ts'
import { countRefs } from './infrastructure/adapters/count-refs.ts'
import { countLinkQueryHandlers } from './application/count-links.ts'
import { countLinks } from './infrastructure/adapters/count-links.ts'
import { countExtraQueryHandlers } from './application/count-extras.ts'
import { assetValueQueryHandlers } from './application/asset-values.ts'
import { countLineCommandHandlers, countLineQueryHandlers } from './application/count-lines.ts'
import { CreateTransfer } from './contracts/transfer.ts'
import { RevaluedV1, parseRevaluedV1 } from './contracts/events/revalued.v1.ts'
import { TransferredV1, parseTransferredV1 } from './contracts/events/transferred.v1.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined

export default defineModule({
  register(ctx) {
    // Finansın ve modülün kendi komutları aynı transaction'da çalışır; komut yolu boot'ta bağlanır.
    const commandsBus = () => {
      if (!commandBus) throw new Error('assets modülü henüz hazır değil')
      return commandBus
    }
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('assets modülü henüz hazır değil')
      return queryBus
    }
    const t = assetsTables(ctx.data)
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      ...assetClassCommandHandlers(t.classes),
      ...locationCommandHandlers(t.locations),
      ...assetCommandHandlers(t, assetRefs(t, bus)),
      ...depreciationRunCommandHandlers(t),
      ...disposalCommandHandlers(t, disposalRefs(t), openSaleInvoice(commandsBus)),
      ...pendingAcquisitionCommandHandlers(t.pendingAcquisitions, pendingAcquisitionRefs(bus), acquisitionCards(commandsBus, bus)),
      updateSettings(t.settings),
      ...improvementCommandHandlers(t, improvementRefs(t, bus)),
      ...revaluationCommandHandlers(t, revaluationRefs(t)),
      ...transferCommandHandlers(t, transferRefs(t, bus), transferLineRefs(t)),
      ...countCommandHandlers(t, countRefs(t, bus)),
      ...countLineCommandHandlers(t, (input) => commandsBus().dispatch(CreateTransfer, input)),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...assetClassQueryHandlers(t.classes),
      ...assetClassExtraQueryHandlers(t.classes),
      ...locationQueryHandlers(t.locations),
      ...assetQueryHandlers(t.assets),
      ...assetLinkQueryHandlers(t.assets, assetLinks(bus)),
      ...assetReportQueryHandlers(t.assets),
      ...assetExtraQueryHandlers(t.assets),
      ...depreciationRunQueryHandlers(t.depreciationRuns),
      ...depreciationRunExtraQueryHandlers(t.depreciationRuns),
      ...disposalQueryHandlers(t.disposals),
      ...disposalLinkQueryHandlers(disposalLinks(bus)),
      ...disposalReportQueryHandlers(t.disposals),
      ...disposalExtraQueryHandlers(t.disposals),
      ...pendingAcquisitionQueryHandlers(t.pendingAcquisitions, t.settings),
      ...pendingAcquisitionLinkQueryHandlers(pendingAcquisitionLinks(bus)),
      ...pendingAcquisitionExtraQueryHandlers(t.pendingAcquisitions),
      getSettings(t.settings),
      overviewPageQueryHandler(bus),
      ...scheduleQueryHandlers(t),
      disposalLookupsHandler(bus),
      ...improvementQueryHandlers(t.improvements),
      ...improvementLinkQueryHandlers(improvementLinks(bus)),
      ...improvementReportQueryHandlers(t.improvements),
      ...improvementExtraQueryHandlers(t.improvements),
      ...revaluationQueryHandlers(t.revaluations),
      ...revaluationExtraQueryHandlers(t.revaluations),
      ...transferQueryHandlers(t.transfers, t.transferLines),
      ...transferLinkQueryHandlers(transferLinks(bus)),
      ...transferExtraQueryHandlers(t.transfers),
      ...countQueryHandlers(t.counts),
      ...countLinkQueryHandlers(countLinks(bus)),
      ...countExtraQueryHandlers(t.counts),
      ...assetValueQueryHandlers(t),
      ...countLineQueryHandlers(t),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.customFields.target({ type: 'assets.asset-class', label: 'Kıymet sınıfı' })
    for (const point of [AssetPanel, CanPostAssetOnDate, DepreciationRunPanel, DisposalPanel]) ctx.extensions.declare(point)
    ctx.events.publish.register({ event: AssetInServiceV1, validate: parseAssetInServiceV1 })
    ctx.customFields.target({ type: 'assets.asset', label: 'Sabit kıymet' })
    ctx.sequences.define(DepreciationRunSequence)
    ctx.sequences.define(DisposalSequence)
    ctx.events.publish.register({ event: DepreciationPostedV1, validate: parseDepreciationPostedV1 })
    ctx.events.publish.register({ event: DisposedV1, validate: parseDisposedV1 })
    ctx.events.publish.register({ event: RevaluedV1, validate: parseRevaluedV1 })
    ctx.events.publish.register({ event: TransferredV1, validate: parseTransferredV1 })
    registerFinanceEvents(ctx.events.subscribe)
    ctx.sequences.define(ImprovementSequence)
    ctx.sequences.define(RevaluationSequence)
    ctx.extensions.declare(RevaluationPanel)
    ctx.sequences.define(TransferSequence)
    ctx.sequences.define(CountSequence)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
    void t
  },
  boot(ctx) {
    commandBus = ctx.commands
    queryBus = ctx.queries
    ctx.logger.info('assets modülü hazır')
  },
})
