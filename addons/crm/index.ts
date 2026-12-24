/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { crmTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { sourceCommandHandlers, sourceQueryHandlers } from './application/source.ts'
import { lostReasonCommandHandlers, lostReasonQueryHandlers } from './application/lost-reason.ts'
import { stageCommandHandlers, stageQueryHandlers } from './application/stage.ts'
import { campaignCommandHandlers, campaignQueryHandlers } from './application/campaign.ts'
import { OpportunitySequence, opportunityCommandHandlers, opportunityQueryHandlers } from './application/opportunity.ts'
import { opportunityRefs } from './infrastructure/adapters/opportunity-refs.ts'
import { opportunityLineRefs } from './infrastructure/adapters/opportunity-line-refs.ts'
import { opportunityLinkQueryHandlers } from './application/opportunity-links.ts'
import { opportunityLinks } from './infrastructure/adapters/opportunity-links.ts'
import { opportunityActions } from './infrastructure/adapters/opportunity-actions.ts'
import { opportunityEventCommandHandlers } from './application/opportunity-events.ts'
import { registerOpportunityEvents } from './infrastructure/adapters/opportunity-events.ts'
import { opportunityPanelQueryHandlers } from './application/opportunity-panels.ts'
import { registerOpportunityPanels } from './infrastructure/adapters/opportunity-panels.ts'
import { opportunityReportQueryHandlers } from './application/opportunity-reports.ts'
import { OpportunityPanel } from './contracts/opportunity.ts'
import { LeadSequence, leadCommandHandlers, leadQueryHandlers } from './application/lead.ts'
import { leadRefs } from './infrastructure/adapters/lead-refs.ts'
import { leadLinkQueryHandlers } from './application/lead-links.ts'
import { leadLinks } from './infrastructure/adapters/lead-links.ts'
import { leadActions } from './infrastructure/adapters/lead-actions.ts'
import { leadReportQueryHandlers } from './application/lead-reports.ts'
import { activityCommandHandlers, activityQueryHandlers } from './application/activity.ts'
import { activityRefs } from './infrastructure/adapters/activity-refs.ts'
import { activityLinkQueryHandlers } from './application/activity-links.ts'
import { activityLinks } from './infrastructure/adapters/activity-links.ts'
import { activityPanelQueryHandlers } from './application/activity-panels.ts'
import { registerActivityPanels } from './infrastructure/adapters/activity-panels.ts'
import { activityReportQueryHandlers } from './application/activity-reports.ts'
import { overviewPageQueryHandler } from './infrastructure/adapters/overview-page.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin komutları aynı transaction'da çalışır; komut yolu boot'ta bağlanır.
    const commandsBus = () => {
      if (!commandBus) throw new Error('crm modülü henüz hazır değil')
      return commandBus
    }
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('crm modülü henüz hazır değil')
      return queryBus
    }
    const t = crmTables(ctx.data)
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      ...sourceCommandHandlers(t.sources),
      ...lostReasonCommandHandlers(t.lostReasons),
      ...stageCommandHandlers(t.stages),
      ...campaignCommandHandlers(t.campaigns),
      ...opportunityCommandHandlers(t.opportunities, t.opportunityLines, opportunityRefs(t, bus), opportunityLineRefs(bus), opportunityActions(commandsBus)),
      ...opportunityEventCommandHandlers(t.opportunities, t.opportunityLines, opportunityActions(commandsBus)),
      ...leadCommandHandlers(t.leads, leadRefs(t, bus), leadActions(commandsBus)),
      ...activityCommandHandlers(t.activities, activityRefs(t, bus)),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...sourceQueryHandlers(t.sources),
      ...lostReasonQueryHandlers(t.lostReasons),
      ...stageQueryHandlers(t.stages),
      ...campaignQueryHandlers(t.campaigns),
      ...opportunityQueryHandlers(t.opportunities, t.opportunityLines),
      ...opportunityLinkQueryHandlers(t.opportunities, opportunityLinks(bus)),
      ...opportunityPanelQueryHandlers(t.opportunities, t.opportunityLines),
      ...opportunityReportQueryHandlers(t.opportunities, t.opportunityLines),
      ...leadQueryHandlers(t.leads),
      ...leadLinkQueryHandlers(leadLinks(bus)),
      ...leadReportQueryHandlers(t.leads),
      ...activityQueryHandlers(t.activities),
      ...activityLinkQueryHandlers(activityLinks(bus)),
      ...activityPanelQueryHandlers(t.activities),
      ...activityReportQueryHandlers(t.activities),
      overviewPageQueryHandler(bus),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.sequences.define(OpportunitySequence)
    ctx.extensions.declare(OpportunityPanel)
    registerOpportunityPanels(ctx.extensions)
    registerOpportunityEvents(ctx.events.subscribe)
    ctx.sequences.define(LeadSequence)
    registerActivityPanels(ctx.extensions)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    void t
  },
  boot(ctx) {
    commandBus = ctx.commands
    queryBus = ctx.queries
    ctx.logger.info('crm modülü hazır')
  },
})
