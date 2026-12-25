/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { crmTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { sourceCommandHandlers, sourceQueryHandlers } from './application/source.ts'
import { lostReasonCommandHandlers, lostReasonQueryHandlers } from './application/lost-reason.ts'
import { stageCommandHandlers, stageQueryHandlers } from './application/stage.ts'
import { campaignCommandHandlers, campaignQueryHandlers } from './application/campaign.ts'
import { campaignExtraQueryHandlers } from './application/campaign-extras.ts'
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
import { OpportunityStageChangedV1, parseOpportunityStageChangedV1 } from './contracts/events/opportunity-stage-changed.v1.ts'
import { OpportunityWonV1, parseOpportunityWonV1 } from './contracts/events/opportunity-won.v1.ts'
import { OpportunityLostV1, parseOpportunityLostV1 } from './contracts/events/opportunity-lost.v1.ts'
import { opportunityReminderCommandHandlers, opportunityReminders } from './application/opportunity-reminders.ts'
import { opportunityExtraQueryHandlers } from './application/opportunity-extras.ts'
import { LeadSequence, leadCommandHandlers, leadQueryHandlers } from './application/lead.ts'
import { leadRefs } from './infrastructure/adapters/lead-refs.ts'
import { leadLinkQueryHandlers } from './application/lead-links.ts'
import { leadLinks } from './infrastructure/adapters/lead-links.ts'
import { leadActions } from './infrastructure/adapters/lead-actions.ts'
import { leadReportQueryHandlers } from './application/lead-reports.ts'
import { LeadCreatedV1, parseLeadCreatedV1 } from './contracts/events/lead-created.v1.ts'
import { LeadConvertedV1, parseLeadConvertedV1 } from './contracts/events/lead-converted.v1.ts'
import { leadExtraQueryHandlers } from './application/lead-extras.ts'
import { activityCommandHandlers, activityQueryHandlers } from './application/activity.ts'
import { activityRefs } from './infrastructure/adapters/activity-refs.ts'
import { activityLinkQueryHandlers } from './application/activity-links.ts'
import { activityLinks } from './infrastructure/adapters/activity-links.ts'
import { activityPanelQueryHandlers } from './application/activity-panels.ts'
import { registerActivityPanels } from './infrastructure/adapters/activity-panels.ts'
import { activityReportQueryHandlers } from './application/activity-reports.ts'
import { activityReminderCommandHandlers, activityReminders } from './application/activity-reminders.ts'
import { activityExtraQueryHandlers } from './application/activity-extras.ts'
import { leadDuplicateCommandHandlers, leadDuplicateQueryHandlers } from './application/lead-duplicates.ts'
import { partnerDirectory } from './infrastructure/adapters/lead-duplicates.ts'
import { registerSalesEvents } from './infrastructure/adapters/sales-events.ts'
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
      ...opportunityReminderCommandHandlers(t.opportunities),
      ...leadCommandHandlers(t.leads, leadRefs(t, bus), leadActions(commandsBus)),
      ...activityCommandHandlers(t.activities, activityRefs(t, bus)),
      ...activityReminderCommandHandlers(t.activities),
      ...leadDuplicateCommandHandlers(t.leads, partnerDirectory(bus)),
      // atlas:commands
    ]
    const queries: unknown[] = [
      ...sourceQueryHandlers(t.sources),
      ...lostReasonQueryHandlers(t.lostReasons),
      ...stageQueryHandlers(t.stages),
      ...campaignQueryHandlers(t.campaigns),
      ...campaignExtraQueryHandlers(t.campaigns),
      ...opportunityQueryHandlers(t.opportunities, t.opportunityLines),
      ...opportunityLinkQueryHandlers(t.opportunities, opportunityLinks(bus)),
      ...opportunityPanelQueryHandlers(t.opportunities, t.opportunityLines),
      ...opportunityReportQueryHandlers(t.opportunities, t.opportunityLines),
      ...opportunityExtraQueryHandlers(t.opportunities),
      ...leadQueryHandlers(t.leads),
      ...leadLinkQueryHandlers(leadLinks(bus)),
      ...leadReportQueryHandlers(t.leads),
      ...leadExtraQueryHandlers(t.leads),
      ...activityQueryHandlers(t.activities),
      ...activityLinkQueryHandlers(activityLinks(bus)),
      ...activityPanelQueryHandlers(t.activities),
      ...activityReportQueryHandlers(t.activities),
      ...activityExtraQueryHandlers(t.activities),
      overviewPageQueryHandler(bus),
      ...leadDuplicateQueryHandlers(t.leads, partnerDirectory(bus)),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.sequences.define(OpportunitySequence)
    ctx.extensions.declare(OpportunityPanel)
    registerOpportunityPanels(ctx.extensions)
    registerOpportunityEvents(ctx.events.subscribe)
    registerSalesEvents(ctx.events.subscribe)
    ctx.events.publish.register({ event: OpportunityStageChangedV1, validate: parseOpportunityStageChangedV1 })
    ctx.events.publish.register({ event: OpportunityWonV1, validate: parseOpportunityWonV1 })
    ctx.events.publish.register({ event: OpportunityLostV1, validate: parseOpportunityLostV1 })
    ctx.customFields.target({ type: 'crm.opportunity', label: 'Fırsat' })
    ctx.jobs.register(opportunityReminders.job as never)
    ctx.jobs.schedule(opportunityReminders.schedule(process.env.ATLAS_CRM_OPPORTUNITY_REMINDERS_CRON || '0 8 * * *'))
    ctx.sequences.define(LeadSequence)
    registerActivityPanels(ctx.extensions)
    ctx.customFields.target({ type: 'crm.activity', label: 'Aktivite' })
    ctx.jobs.register(activityReminders.job as never)
    ctx.jobs.schedule(activityReminders.schedule(process.env.ATLAS_CRM_ACTIVITY_REMINDERS_CRON || '0 8 * * *'))
    ctx.customFields.target({ type: 'crm.campaign', label: 'Kampanya' })
    ctx.events.publish.register({ event: LeadCreatedV1, validate: parseLeadCreatedV1 })
    ctx.events.publish.register({ event: LeadConvertedV1, validate: parseLeadConvertedV1 })
    ctx.customFields.target({ type: 'crm.lead', label: 'Aday' })
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
    void t
  },
  boot(ctx) {
    commandBus = ctx.commands
    queryBus = ctx.queries
    ctx.logger.info('crm modülü hazır')
  },
})
