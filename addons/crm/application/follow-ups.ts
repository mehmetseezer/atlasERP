/**
 * Takip listesi (ADR-0084): bugün ilgi isteyen aday, fırsat ve görevler. Liste saklanmaz; aktivite, aday, fırsat ve satıştaki
 * teklif kayıtlarından bulunur. Kural domain/follow-up.ts içindedir.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetFollowUps, GetRelationship, LeadMachine, OpportunityMachine, type FollowUpDto, type FollowUpScope, type RelationshipDto } from '../contracts/index.ts'
import { FOLLOW_UP_REASONS, followUpReason, type FollowUpRules } from '../domain/follow-up.ts'
import { toActivity, visibleActivity, type ActivityRow } from './activity.ts'
import { visibleLead, type LeadRow } from './lead.ts'
import { isHot } from './lead-scoring.ts'
import { visibleOpportunity, type OpportunityRow } from './opportunity.ts'
import { loadSettings } from './settings.ts'
import type { CrmTables } from './tables.ts'
import type { TeamDirectory } from './team-directory.ts'

export type FollowUpTables = Pick<CrmTables, 'leads' | 'opportunities' | 'activities' | 'sources' | 'settings'>
/** Başka modüllerden okunanlar (infrastructure/adapters/follow-ups.ts); görme izni yoksa boş döner. */
export interface FollowUpSources {
  partners(): Promise<ReadonlyArray<{ readonly id: string; readonly name: string; readonly phone: string; readonly email: string }>>
  /** Müşteriye gönderilmiş, cevap bekleyen teklifler; `source` fırsatın kimliğidir */
  sentQuotes(): Promise<ReadonlyArray<{ readonly id: string; readonly source: string; readonly followUpOn: string }>>
}
/** Kullanıcının görebildiği kayıtlar; izni yoksa null */
export interface FollowUpView {
  readonly leads: ((row: LeadRow) => boolean) | null
  readonly opportunities: ((row: OpportunityRow) => boolean) | null
  readonly activities: ((row: ActivityRow) => boolean) | null
}

const OPEN_LEADS: readonly string[] = LeadMachine.editable
const OPEN_OPPORTUNITIES: readonly string[] = OpportunityMachine.editable

/** Görüşmenin yapıldığı gün: sonradan işlenen eski görüşmede aktivitenin kendi tarihi, yoksa tamamlandığı gün. */
const doneOn = (a: ActivityRow): string => (a.due_on < localDate(new Date(a.created_at)) ? a.due_on : localDate(new Date(a.updated_at)))
const byDue = (a: ActivityRow, b: ActivityRow) => `${a.due_on} ${a.due_time || '99'}`.localeCompare(`${b.due_on} ${b.due_time || '99'}`)

interface Contacts {
  readonly next: ActivityRow | undefined
  /** Ulaşılan son görüşme; biten görev görüşme sayılmaz */
  readonly last: ActivityRow | undefined
  readonly lastOn: string | null
}
function contactsOf(rows: readonly ActivityRow[]): Contacts {
  const next = rows.filter((a) => a.status === 'planned').sort(byDue)[0]
  const last = rows.filter((a) => a.status === 'done' && a.kind !== 'task' && a.result !== 'no_answer').sort((a, b) => doneOn(b).localeCompare(doneOn(a)) || b.updated_at.localeCompare(a.updated_at))[0]
  return { next, last, lastOn: last ? doneOn(last) : null }
}
const activityPart = (a: ActivityRow | undefined, today: string) =>
  a && a.due_on <= today ? { id: a.id, kind: toActivity(a).kind, subject: a.subject, dueOn: a.due_on, dueTime: a.due_time } : null

const leadFacts = (l: LeadRow, c: Contacts) => ({ fresh: l.status === 'new' && !c.last, createdOn: localDate(new Date(l.created_at)), lastTouch: c.lastOn, nextOn: c.next?.due_on ?? null, expectedClose: null, quoteFollowUp: null })
const opportunityFacts = (o: OpportunityRow, c: Contacts, quoteFollowUp: string | null) => ({ fresh: false, createdOn: localDate(new Date(o.created_at)), lastTouch: c.lastOn, nextOn: c.next?.due_on ?? null, expectedClose: o.expected_close, quoteFollowUp })

/**
 * Görüşme geçmişi ve planı, kaydı açan herkes için aynıdır: başkasının planladığı görüşme de kaydı sessiz olmaktan çıkarır. Kendi
 * adına düşmeyen aktivitenin notu, aktiviteyi göremeyen kullanıcıya verilmez.
 */
export async function collectFollowUps(t: FollowUpTables, sources: FollowUpSources, view: FollowUpView, today: string): Promise<FollowUpDto[]> {
  const settings = await loadSettings(t.settings)
  const rules: FollowUpRules = settings
  const [leads, opportunities, activities] = await Promise.all([
    view.leads ? t.leads.select({ where: { status: { in: [...OPEN_LEADS] } } }) : [],
    view.opportunities ? t.opportunities.select({ where: { status: { in: [...OPEN_OPPORTUNITIES] } } }) : [],
    t.activities.find({}),
  ])
  const [partners, quotes] = opportunities.length ? await Promise.all([sources.partners(), sources.sentQuotes()]) : [[], []]
  // Fırsat bir adaydan geldiyse aranacak kişi bellidir.
  const origin = new Map((opportunities.length ? await t.leads.select({ where: { status: 'converted', opportunity_id: { in: opportunities.map((o) => o.id) } } }) : []).map((l) => [l.opportunity_id!, l]))
  const partner = new Map(partners.map((p) => [p.id, p]))
  const quoteOf = new Map([...quotes].sort((a, b) => b.followUpOn.localeCompare(a.followUpOn)).map((q) => [q.source, q]))
  const byOpportunity = Map.groupBy(activities.filter((a) => a.opportunity_id), (a) => a.opportunity_id!)
  const byLead = Map.groupBy(activities.filter((a) => a.lead_id && !a.opportunity_id), (a) => a.lead_id!)
  const seen = (a: ActivityRow | undefined) => (a && view.activities?.(a) ? a : undefined)
  const noteOf = (c: Contacts) => ({ lastNote: seen(c.last)?.outcome ?? '', lastOn: c.lastOn })

  const out: FollowUpDto[] = []
  for (const l of leads.filter((row) => view.leads!(row))) {
    const c = contactsOf(byLead.get(l.id) ?? [])
    const why = followUpReason(leadFacts(l, c), today, rules)
    if (why)
      out.push({
        type: 'lead', id: l.id, number: l.number, title: l.title, ...why, company: l.company_name, contact: l.contact_name, phone: l.phone, email: l.email, ownerId: l.owner_id,
        hot: isHot(l, settings.hotLeadScore), revenue: null, activity: activityPart(seen(c.next), today), ...noteOf(c), quotationId: null,
      })
  }
  for (const o of opportunities.filter((row) => view.opportunities!(row))) {
    const c = contactsOf(byOpportunity.get(o.id) ?? [])
    const quote = quoteOf.get(o.id)
    const why = followUpReason(opportunityFacts(o, c, quote?.followUpOn || null), today, rules)
    const p = partner.get(o.partner_id)
    const from = origin.get(o.id)
    if (why)
      out.push({
        type: 'opportunity', id: o.id, number: o.number, title: o.name, ...why, company: p?.name ?? from?.company_name ?? '', contact: from?.contact_name ?? '', phone: from?.phone || p?.phone || '', email: from?.email || p?.email || '', ownerId: o.owner_id,
        hot: false, revenue: o.expected_revenue, activity: activityPart(seen(c.next), today), ...noteOf(c), quotationId: why.reason === 'quoteDue' ? quote!.id : null,
      })
  }
  if (view.activities) {
    const related = new Set([...leads, ...opportunities].map((r) => r.id))
    const loose = activities.filter((a) => a.status === 'planned' && a.due_on <= today && view.activities!(a))
    const closed = await closedSubjects(t, loose)
    for (const a of loose) {
      const subject = a.opportunity_id ?? a.lead_id
      // Kaydın kendi satırı aktiviteyi zaten gösterir; aynı kaydın ikinci aktivitesi ve göremediği kaydınki ayrıca listelenir.
      if (subject && (closed.has(subject) || out.some((x) => x.activity?.id === a.id))) continue
      const why = followUpReason({ fresh: false, createdOn: a.due_on, lastTouch: null, nextOn: a.due_on, expectedClose: null, quoteFollowUp: null }, today, rules)!
      const home = subject && related.has(subject) ? out.find((x) => x.id === subject) : undefined
      out.push({
        type: 'task', id: a.id, number: '', title: a.subject, ...why, company: home?.company ?? '', contact: home?.contact ?? '', phone: home?.phone ?? '', email: home?.email ?? '', ownerId: a.owner_id,
        hot: false, revenue: null, activity: activityPart(a, today), lastNote: '', lastOn: null, quotationId: null,
      })
    }
  }
  const rank = (x: FollowUpDto) => FOLLOW_UP_REASONS.indexOf(x.reason)
  const time = (x: FollowUpDto) => x.activity?.dueTime || '99'
  return out.sort((a, b) => rank(a) - rank(b) || Number(b.hot) - Number(a.hot) || b.days - a.days || time(a).localeCompare(time(b)) || a.title.localeCompare(b.title, 'tr'))
}

/** Elenen aday ve kaybedilen fırsat: kalan planlı aktiviteleri artık iş değildir. */
export async function closedSubjects(t: Pick<CrmTables, 'leads' | 'opportunities'>, rows: readonly ActivityRow[]): Promise<ReadonlySet<string>> {
  const ids = (column: 'lead_id' | 'opportunity_id') => [...new Set(rows.flatMap((a) => a[column] ?? []))]
  const [leads, opportunities] = [ids('lead_id'), ids('opportunity_id')]
  return new Set([
    ...(leads.length ? await t.leads.select({ where: { id: { in: leads }, status: 'disqualified' } }) : []),
    ...(opportunities.length ? await t.opportunities.select({ where: { id: { in: opportunities }, status: 'lost' } }) : []),
  ].map((r) => r.id))
}

export async function followUpView(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: TeamDirectory): Promise<FollowUpView> {
  const [leads, opportunities, activities] = await Promise.all(['crm.lead.read', 'crm.opportunity.read', 'crm.activity.read'].map((p) => ctx.can(p)))
  return {
    leads: leads ? await visibleLead(ctx, teams) : null,
    opportunities: opportunities ? await visibleOpportunity(ctx, teams) : null,
    activities: activities ? await visibleActivity(ctx, teams) : null,
  }
}

export function followUpQueryHandlers(t: FollowUpTables, teams: TeamDirectory, sources: FollowUpSources) {
  const list: QueryHandlerRegistration<{ scope: FollowUpScope; ownerId?: string }, FollowUpDto[]> = {
    query: GetFollowUps,
    access: { permission: 'crm.workspace.read' },
    validate(input) {
      const r = new InputReader(input)
      const scope = (r.text('scope', { required: true, pattern: /^(mine|all)$/ }) ?? 'mine') as FollowUpScope
      const ownerId = r.text('ownerId', { pattern: ID })
      r.done()
      return { scope, ...(ownerId ? { ownerId } : {}) }
    },
    async handle({ scope, ownerId }, ctx) {
      const rows = await collectFollowUps(t, sources, await followUpView(ctx, teams), localDate(ctx.now()))
      if (ownerId) return rows.filter((x) => x.ownerId === ownerId)
      return scope === 'all' ? rows : rows.filter((x) => !x.ownerId || x.ownerId === ctx.principal?.userId)
    },
  }

  const relationship: QueryHandlerRegistration<{ leadId?: string; opportunityId?: string }, RelationshipDto> = {
    query: GetRelationship,
    access: { permission: 'crm.activity.read' },
    validate(input) {
      const r = new InputReader(input)
      const leadId = r.text('leadId', { pattern: ID })
      const opportunityId = r.text('opportunityId', { pattern: ID })
      r.done()
      if (!leadId === !opportunityId) throw new ValidationError(__('Aday ya da fırsattan biri seçilmeli.'), [])
      return leadId ? { leadId } : { opportunityId: opportunityId! }
    },
    async handle(input, ctx) {
      const view = await followUpView(ctx, teams)
      const today = localDate(ctx.now())
      const rules = await loadSettings(t.settings)
      const seen = (rows: readonly ActivityRow[]) => rows.filter((a) => view.activities?.(a))
      const planned = (rows: readonly ActivityRow[]) => rows.filter((a) => a.status === 'planned').sort(byDue).map(toActivity)
      const history = (rows: readonly ActivityRow[]) =>
        rows
          .filter((a) => a.status === 'done')
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
          .map(toActivity)
      if (input.leadId) {
        const lead = await t.leads.findOne({ id: input.leadId })
        if (!lead || !view.leads?.(lead)) throw new NotFoundError(__('Aday bulunamadı.'))
        const all = await t.activities.find({ lead_id: lead.id })
        const c = contactsOf(all)
        return {
          contact: { company: lead.company_name, name: lead.contact_name, phone: lead.phone, email: lead.email },
          planned: planned(seen(all)),
          history: history(seen(all)),
          attention: (OPEN_LEADS.includes(lead.status) && followUpReason(leadFacts(lead, c), today, rules)) || null,
          lead: null,
        }
      }
      const opportunity = await t.opportunities.findOne({ id: input.opportunityId! })
      if (!opportunity || !view.opportunities?.(opportunity)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      const from = await t.leads.findOne({ opportunity_id: opportunity.id })
      const own = await t.activities.find({ opportunity_id: opportunity.id })
      // Adayken yapılan görüşmeler fırsatın geçmişinde de görünür.
      const before = from ? (await t.activities.find({ lead_id: from.id })).filter((a) => a.opportunity_id !== opportunity.id) : []
      const open = OPEN_OPPORTUNITIES.includes(opportunity.status)
      const quote = open ? (await sources.sentQuotes()).filter((q) => q.source === opportunity.id).map((q) => q.followUpOn).sort()[0] : undefined
      const c = contactsOf(own)
      const partner = (await sources.partners()).find((p) => p.id === opportunity.partner_id)
      const source = from?.source_id ? await t.sources.findOne({ id: from.source_id }) : undefined
      return {
        contact: { company: partner?.name ?? from?.company_name ?? '', name: from?.contact_name ?? '', phone: from?.phone || partner?.phone || '', email: from?.email || partner?.email || '' },
        planned: planned(seen(own)),
        history: history(seen([...own, ...before])),
        attention: (open && followUpReason(opportunityFacts(opportunity, c, quote || null), today, rules)) || null,
        lead: from && view.leads?.(from) ? { id: from.id, number: from.number, title: from.title, message: from.message, source: source?.name ?? '' } : null,
      }
    },
  }
  return [list, relationship]
}
