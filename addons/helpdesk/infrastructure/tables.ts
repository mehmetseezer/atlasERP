import type { RegisterContext } from '@atlas/sdk'
import type { HelpdeskTables } from '../application/tables.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { TeamRow } from '../application/team.ts'
import type { TeamMemberRow } from '../application/team-member.ts'
import type { CategoryRow } from '../application/category.ts'
import type { SlaPolicyRow } from '../application/sla-policy.ts'
import type { MacroRow } from '../application/macro.ts'
import type { MailboxRow } from '../application/mailbox.ts'
import type { ClockRow, MailboxStateRow, MessageRow, TicketRow, TimeRow } from '../application/rows.ts'
import type { ArticleRow } from '../application/article.ts'
// atlas:row-imports

export function helpdeskTables(data: RegisterContext['data']): HelpdeskTables {
  return {
    settings: data.table<SettingsRow>('helpdesk_settings'),
    teams: data.table<TeamRow>('helpdesk_teams'),
    teamMembers: data.table<TeamMemberRow>('helpdesk_team_members'),
    categories: data.table<CategoryRow>('helpdesk_categories'),
    slaPolicies: data.table<SlaPolicyRow>('helpdesk_sla_policies'),
    macros: data.table<MacroRow>('helpdesk_macros'),
    mailboxes: data.table<MailboxRow>('helpdesk_mailboxes'),
    tickets: data.table<TicketRow>('helpdesk_tickets'),
    messages: data.table<MessageRow>('helpdesk_messages'),
    clocks: data.table<ClockRow>('helpdesk_ticket_clocks'),
    mailboxStates: data.table<MailboxStateRow>('helpdesk_mailbox_states'),
    articles: data.table<ArticleRow>('helpdesk_articles'),
    timeEntries: data.table<TimeRow>('helpdesk_time_entries'),
    // atlas:tables
  }
}
