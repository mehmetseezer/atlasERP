/** Composition root (PDF 4.7): yalnızca register / boot; iş mantığı yok. Üreten: atlas module:new */
import { defineModule, type CommandBus, type QueryBus } from '@atlas/sdk'
import { helpdeskTables } from './infrastructure/tables.ts'
import { registerPermissions } from './registration/permissions.ts'
import { registerNavigation } from './registration/navigation.ts'
import { registerWidgets } from './registration/widgets.ts'
import { registerRoutes } from './presentation/http/routes.ts'
import { getSettings, updateSettings } from './application/settings.ts'
import { teamCommandHandlers, teamQueryHandlers } from './application/team.ts'
import { teamRefs } from './infrastructure/adapters/team-refs.ts'
import { teamLinkQueryHandlers } from './application/team-links.ts'
import { teamLinks } from './infrastructure/adapters/team-links.ts'
import { TeamPanel } from './contracts/team.ts'
import { teamMemberCommandHandlers, teamMemberQueryHandlers } from './application/team-member.ts'
import { teamMemberRefs } from './infrastructure/adapters/team-member-refs.ts'
import { teamMemberLinkQueryHandlers } from './application/team-member-links.ts'
import { teamMemberLinks } from './infrastructure/adapters/team-member-links.ts'
import { teamMemberPanelQueryHandlers } from './application/team-member-panels.ts'
import { registerTeamMemberPanels } from './infrastructure/adapters/team-member-panels.ts'
import { categoryCommandHandlers, categoryQueryHandlers } from './application/category.ts'
import { categoryRefs } from './infrastructure/adapters/category-refs.ts'
import { slaPolicyCommandHandlers, slaPolicyQueryHandlers } from './application/sla-policy.ts'
import { slaPolicyRefs } from './infrastructure/adapters/sla-policy-refs.ts'
import { slaPolicyLinkQueryHandlers } from './application/sla-policy-links.ts'
import { slaPolicyLinks } from './infrastructure/adapters/sla-policy-links.ts'
import { macroCommandHandlers, macroQueryHandlers } from './application/macro.ts'
import { mailboxCommandHandlers, mailboxQueryHandlers } from './application/mailbox.ts'
import { mailboxRefs } from './infrastructure/adapters/mailbox-refs.ts'
import { TicketSequence, ticketCommandHandlers, ticketQueryHandlers } from './application/ticket.ts'
import { ticketRefs } from './infrastructure/adapters/ticket-refs.ts'
import { ticketLinkQueryHandlers } from './application/ticket-links.ts'
import { ticketLinks } from './infrastructure/adapters/ticket-links.ts'
import { ticketPanelQueryHandlers } from './application/ticket-panels.ts'
import { registerTicketPanels } from './infrastructure/adapters/ticket-panels.ts'
import { ticketReportQueryHandlers } from './application/ticket-reports.ts'
import { TicketPanel } from './contracts/ticket.ts'
import { TicketCreatedV1, parseTicketCreatedV1 } from './contracts/events/ticket-created.v1.ts'
import { ticketExtraQueryHandlers } from './application/ticket-extras.ts'
import { TicketResolvedV1, parseTicketResolvedV1 } from './contracts/events/ticket-resolved.v1.ts'
import { TicketClosedV1, parseTicketClosedV1 } from './contracts/events/ticket-closed.v1.ts'
import { SlaBreachedV1, parseSlaBreachedV1 } from './contracts/events/sla-breached.v1.ts'
import { messageCommandHandlers, messageQueryHandlers } from './application/messages.ts'
import { slaQueryHandlers, sweepCommandHandler } from './application/sla-queries.ts'
import { forgetMailbox, mailboxReadingCommandHandlers, mailboxReadingQueryHandlers } from './application/mailbox-reading.ts'
import { fetchMail, schedules, sendMessage, sweep } from './application/mail-jobs.ts'
import { helpdeskServices } from './infrastructure/adapters/services.ts'
import { ArticleSequence, articleCommandHandlers, articleQueryHandlers } from './application/article.ts'
import { articleRefs } from './infrastructure/adapters/article-refs.ts'
import { articleReportQueryHandlers } from './application/article-reports.ts'
import { articleExtraQueryHandlers } from './application/article-extras.ts'
import { articleSuggestHandler, ticketWorkCommandHandlers, ticketWorkQueryHandlers } from './application/ticket-work-handlers.ts'
import { satisfactionHandler } from './application/satisfaction.ts'
import { ticketProjects } from './infrastructure/adapters/projects.ts'
// atlas:imports

let queryBus: QueryBus | undefined
let commandBus: CommandBus | undefined
let available: ((id: string) => boolean) | undefined

export default defineModule({
  register(ctx) {
    // Başka modüllerin kayıtları sorguyla okunur; sorgu yolu boot'ta bağlanır.
    const bus = () => {
      if (!queryBus) throw new Error('helpdesk modülü henüz hazır değil')
      return queryBus
    }
    const t = helpdeskTables(ctx.data)
    const commandsBus = () => {
      if (!commandBus) throw new Error('helpdesk modülü henüz hazır değil')
      return commandBus
    }
    const ready = (id: string) => () => available?.(id) ?? false
    const deps = { t, s: { ...helpdeskServices(bus, ready('hr')), projects: ticketProjects(bus, commandsBus, ready('project')) } }
    registerPermissions(ctx.permissions)
    const commands: unknown[] = [
      updateSettings(t.settings),
      ...teamCommandHandlers(t.teams, teamRefs(bus)),
      ...teamMemberCommandHandlers(t.teamMembers, teamMemberRefs(t, bus)),
      ...categoryCommandHandlers(t.categories, categoryRefs(t)),
      ...slaPolicyCommandHandlers(t.slaPolicies, slaPolicyRefs(t, bus)),
      ...macroCommandHandlers(t.macros),
      ...mailboxCommandHandlers(t.mailboxes, mailboxRefs(t), forgetMailbox(t)),
      ...ticketCommandHandlers(deps, ticketRefs(t, bus)),
      ...messageCommandHandlers(deps),
      sweepCommandHandler(deps),
      ...mailboxReadingCommandHandlers(t),
      ...articleCommandHandlers(t.articles, articleRefs(t)),
      ...ticketWorkCommandHandlers(deps),
      // atlas:commands
    ]
    const queries: unknown[] = [
      getSettings(t.settings),
      ...teamQueryHandlers(t.teams),
      ...teamLinkQueryHandlers(teamLinks(bus)),
      ...teamMemberQueryHandlers(t.teamMembers),
      ...teamMemberLinkQueryHandlers(teamMemberLinks(bus)),
      ...teamMemberPanelQueryHandlers(t.teamMembers),
      ...categoryQueryHandlers(t.categories),
      ...slaPolicyQueryHandlers(t.slaPolicies),
      ...slaPolicyLinkQueryHandlers(slaPolicyLinks(bus)),
      ...macroQueryHandlers(t.macros),
      ...mailboxQueryHandlers(t.mailboxes),
      ...ticketQueryHandlers(t),
      ...ticketLinkQueryHandlers(ticketLinks(bus)),
      ...ticketPanelQueryHandlers(t),
      ...ticketReportQueryHandlers(t),
      ...ticketExtraQueryHandlers(t),
      ...messageQueryHandlers(deps),
      ...slaQueryHandlers(deps),
      ...mailboxReadingQueryHandlers(t),
      ...articleQueryHandlers(t.articles),
      ...articleReportQueryHandlers(t.articles),
      ...articleExtraQueryHandlers(t.articles),
      ...ticketWorkQueryHandlers(deps),
      articleSuggestHandler(t),
      satisfactionHandler(t),
      // atlas:queries
    ]
    for (const handler of commands) ctx.commands.register(handler as never)
    for (const handler of queries) ctx.queries.register(handler as never)
    ctx.extensions.declare(TeamPanel)
    registerTeamMemberPanels(ctx.extensions)
    ctx.sequences.define(TicketSequence)
    ctx.extensions.declare(TicketPanel)
    registerTicketPanels(ctx.extensions)
    ctx.events.publish.register({ event: TicketCreatedV1, validate: parseTicketCreatedV1 })
    ctx.customFields.target({ type: 'helpdesk.ticket', label: 'Bilet' })
    ctx.events.publish.register({ event: TicketResolvedV1, validate: parseTicketResolvedV1 })
    ctx.events.publish.register({ event: TicketClosedV1, validate: parseTicketClosedV1 })
    ctx.events.publish.register({ event: SlaBreachedV1, validate: parseSlaBreachedV1 })
    for (const job of [sendMessage, fetchMail, sweep]) ctx.jobs.register(job as never)
    const crons = { mail: process.env.ATLAS_HELPDESK_MAIL_CRON || '*/2 * * * *', sla: process.env.ATLAS_HELPDESK_SLA_CRON || '*/5 * * * *' }
    for (const schedule of schedules(crons)) ctx.jobs.schedule(schedule)
    ctx.sequences.define(ArticleSequence)
    registerRoutes(ctx.http)
    registerNavigation(ctx.navigation)
    registerWidgets(ctx.widgets)
  },
  boot(ctx) {
    queryBus = ctx.queries
    commandBus = ctx.commands
    available = (id) => ctx.isModuleAvailable(id)
    ctx.logger.info('helpdesk modülü hazır')
  },
})
