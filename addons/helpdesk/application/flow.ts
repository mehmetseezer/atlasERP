/** Biletin açılması ve değişmesi: bütün komutlar, gelen e-posta ve günlük işler buradan geçer. */
import type { HandlerContext } from '@atlas/sdk'
import { ticketChanges, toTicket, TicketSequence } from './ticket-row.ts'
import { pickAssignee } from './assignment.ts'
import { openClock, syncClock } from './clock.ts'
import { noticeResolved } from './outbox.ts'
import type { HelpdeskServices, TicketRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import type { HelpdeskTables } from './tables.ts'
import { signalTicket, type TicketSignal } from './ticket-signals.ts'

const RESOURCE = 'helpdesk.ticket'

export interface HelpdeskDeps {
  readonly t: HelpdeskTables
  readonly s: HelpdeskServices
}
export type TicketColumns = Omit<TicketRow, 'id' | 'company_id' | 'number' | 'status' | 'version' | 'created_at' | 'updated_at' | 'created_by' | 'mailbox_id' | 'merged_into_id' | 'project_id' | 'survey_sent_at' | 'csat_score' | 'csat_comment' | 'csat_at'>

/** Boş ekip ve öncelik kategoriden, öncelik yoksa ayarlardan gelir; temsilci seçilmediyse ekibin atama kuralı çalışır. */
export async function openTicket(d: HelpdeskDeps, ctx: HandlerContext, given: TicketColumns, mailboxId: string | null = null): Promise<TicketRow> {
  const { t, s } = d
  const category = given.category_id ? await t.categories.findOne({ id: given.category_id }) : undefined
  const teamId = given.team_id ?? category?.default_team_id ?? null
  const assigneeId = given.assignee_id ?? (await pickAssignee(t, s, ctx, teamId))
  const now = ctx.now().toISOString()
  const row: TicketRow = {
    ...given,
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(TicketSequence.code),
    priority: given.priority ?? category?.default_priority ?? (await loadSettings(t.settings)).defaultPriority,
    team_id: teamId,
    assignee_id: assigneeId,
    created_by: ctx.principal?.kind === 'system' ? null : (ctx.principal?.userId ?? null),
    mailbox_id: mailboxId,
    merged_into_id: null,
    project_id: null,
    survey_sent_at: null,
    csat_score: null,
    csat_comment: '',
    csat_at: null,
    status: assigneeId ? 'open' : 'new',
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await t.tickets.insert(row)
  await openClock(t, s, ctx, row)
  ctx.audit.resource(RESOURCE, row.id)
  await signalTicket(t, ctx, 'create', toTicket(row))
  return row
}

/** Değişikliği sürüm denetimiyle yazar; saat, geçmiş, olay ve bildirim aynı transaction'dadır. */
export async function changeTicket(
  d: HelpdeskDeps,
  ctx: HandlerContext,
  before: TicketRow,
  given: Partial<TicketRow>,
  on: TicketSignal,
  options: { readonly version?: number; readonly answered?: boolean } = {}
): Promise<TicketRow> {
  const { t, s } = d
  const patch = { ...given, updated_at: ctx.now().toISOString() }
  const teamChanged = patch.team_id !== undefined && patch.team_id !== before.team_id
  const assignee = patch.assignee_id !== undefined ? patch.assignee_id : before.assignee_id
  if (teamChanged && !assignee) patch.assignee_id = await pickAssignee(t, s, ctx, patch.team_id!)
  // Atanan yeni bilet açık olur
  if ((patch.status ?? before.status) === 'new' && (patch.assignee_id !== undefined ? patch.assignee_id : before.assignee_id)) patch.status = 'open'
  const version = await t.tickets.updateVersioned({ id: before.id }, options.version ?? before.version, patch)
  const after: TicketRow = { ...before, ...patch, version }
  await syncClock(t, s, ctx, before, after)
  ctx.audit.resource(RESOURCE, after.id, ticketChanges(before, after))
  await signalTicket(t, ctx, on, toTicket(after), toTicket(before))
  if (before.status !== 'resolved' && after.status === 'resolved') await noticeResolved(d, ctx, after, options.answered)
  return after
}
