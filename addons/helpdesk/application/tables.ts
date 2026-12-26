import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { TeamRow } from './team.ts'
import type { TeamMemberRow } from './team-member.ts'
import type { CategoryRow } from './category.ts'
import type { SlaPolicyRow } from './sla-policy.ts'
import type { MacroRow } from './macro.ts'
import type { MailboxRow } from './mailbox.ts'
import type { ClockRow, MailboxStateRow, MessageRow, TicketRow, TimeRow } from './rows.ts'
import type { ArticleRow } from './article.ts'
// atlas:row-imports

export interface HelpdeskTables {
  settings: ScopedTable<SettingsRow>
  teams: ScopedTable<TeamRow>
  teamMembers: ScopedTable<TeamMemberRow>
  categories: ScopedTable<CategoryRow>
  slaPolicies: ScopedTable<SlaPolicyRow>
  macros: ScopedTable<MacroRow>
  mailboxes: ScopedTable<MailboxRow>
  tickets: ScopedTable<TicketRow>
  messages: ScopedTable<MessageRow>
  clocks: ScopedTable<ClockRow>
  mailboxStates: ScopedTable<MailboxStateRow>
  articles: ScopedTable<ArticleRow>
  timeEntries: ScopedTable<TimeRow>
  // atlas:table-types
}
