/**
 * Görüşme kaydı (ADR-0084): yapılan görüşmenin sonucu ve sonraki adım tek işlemde yazılır. Aktiviteler modülün kendi komutlarıyla
 * açılır ve kapanır; izin, puan ve bildirim kuralları orada çalışır.
 */
import { NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandBus, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { CompleteActivity, CreateActivity, LeadMachine, LogContact, OpportunityMachine, type ActivityDto, type ActivityKind, type ActivityResult, type ContactLogInput } from '../contracts/index.ts'
import { TIME, toActivity, visibleActivity, type ActivityRow } from './activity.ts'
import { applyLeadStep, leadChanges, visibleLead, type LeadActions, type LeadRow } from './lead.ts'
import { opportunityChanges, visibleOpportunity, type OpportunityRow } from './opportunity.ts'
import type { CrmTables } from './tables.ts'
import type { TeamDirectory } from './team-directory.ts'

const KIND = /^(call|meeting|email|task)$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
/** Konusu yazılmayan sonraki adımın adı; saklanır */
const KIND_NAMES: Record<ActivityKind, string> = { call: sourceText('Arama'), meeting: sourceText('Toplantı'), email: sourceText('E-posta'), task: sourceText('Görev') }

type Tables = Pick<CrmTables, 'activities' | 'leads' | 'opportunities'>

function validate(raw: unknown): ContactLogInput {
  const r = new InputReader(raw)
  const activityId = r.text('activityId', { pattern: ID })
  const leadId = r.text('leadId', { pattern: ID })
  const opportunityId = r.text('opportunityId', { pattern: ID })
  const pick = { pattern: KIND, patternMessage: __('listeden bir değer seçin') }
  const kind = r.text('kind', { required: true, ...pick }) as ActivityKind
  const result = r.text('result', { required: true, pattern: /^(reached|no_answer)$/, patternMessage: __('listeden bir değer seçin') }) as ActivityResult
  const outcome = r.text('outcome', { required: result === 'reached' && kind !== 'task', max: 2000 }) ?? ''
  const durationMin = r.int('durationMin', { min: 0 })
  const given = (raw as { next?: unknown } | null)?.next
  let next: ContactLogInput['next']
  if (given) {
    const n = new InputReader(given)
    const subject = n.text('subject', { max: 200 })
    const dueTime = n.text('dueTime', { max: 5, pattern: TIME, patternMessage: __('SS:DD biçiminde saat') })
    next = {
      kind: n.text('kind', { required: true, ...pick }) as ActivityKind,
      dueOn: n.text('dueOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) ?? '',
      ...(subject ? { subject } : {}),
      ...(dueTime ? { dueTime } : {}),
    }
    r.absorb('next', n)
  }
  if (!activityId && !leadId && !opportunityId) r.issues.push({ path: 'leadId', message: __('aday ya da fırsat seçilmeli') })
  r.done()
  return {
    ...(activityId ? { activityId } : {}),
    ...(leadId ? { leadId } : {}),
    ...(opportunityId ? { opportunityId } : {}),
    kind,
    result,
    outcome,
    ...(durationMin !== undefined ? { durationMin } : {}),
    ...(next ? { next } : {}),
  }
}

export function contactLogHandler(t: Tables, teams: TeamDirectory, actions: LeadActions, commands: () => CommandBus): CommandHandlerRegistration<ContactLogInput, { activity: ActivityDto; next: ActivityDto | null }> {
  async function plannedActivity(id: string, ctx: HandlerContext): Promise<ActivityRow> {
    const row = await t.activities.lockForUpdate({ id })
    if (!row || !(await visibleActivity(ctx, teams))(row)) throw new NotFoundError(__('Aktivite bulunamadı.'))
    if (row.status !== 'planned') throw new ValidationError(__('Bu aktivitenin sonucu zaten yazılmış.'), [])
    return row
  }
  async function findLead(id: string, ctx: HandlerContext): Promise<LeadRow> {
    const row = await t.leads.lockForUpdate({ id })
    if (!row || !(await visibleLead(ctx, teams))(row)) throw new NotFoundError(__('Aday bulunamadı.'))
    return row
  }
  async function findOpportunity(id: string, ctx: HandlerContext): Promise<OpportunityRow> {
    const row = await t.opportunities.lockForUpdate({ id })
    if (!row || !(await visibleOpportunity(ctx, teams))(row)) throw new NotFoundError(__('Fırsat bulunamadı.'))
    return row
  }

  return {
    command: LogContact,
    access: { permission: 'crm.activity.complete' },
    validate,
    async handle(input, ctx) {
      const me = ctx.principal?.userId ?? null
      const today = localDate(ctx.now())
      if (input.next && input.next.dueOn < today) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'next.dueOn', message: __('bugünden önce olamaz') }])
      const planned = input.activityId ? await plannedActivity(input.activityId, ctx) : undefined
      const opportunityId = planned ? planned.opportunity_id : input.opportunityId
      const leadId = planned ? planned.lead_id : input.leadId
      // Aktivitesi kendisine verilmiş kullanıcı, kaydın kendisini göremese de sonucu yazabilir.
      const opportunity = opportunityId ? await findOpportunity(opportunityId, ctx).catch(ignoreHidden(planned)) : undefined
      const lead = !opportunity && leadId ? await findLead(leadId, ctx).catch(ignoreHidden(planned)) : undefined
      const open = opportunity ? (OpportunityMachine.editable as readonly string[]).includes(opportunity.status) : lead ? (LeadMachine.editable as readonly string[]).includes(lead.status) : false

      // 1. Sonuç
      const outcome = input.outcome || (input.result === 'no_answer' ? sourceText('Ulaşılamadı') : sourceText('Yapıldı'))
      const ownerId = opportunity?.owner_id ?? lead?.owner_id ?? me
      const links = { ...(opportunityId ? { opportunityId } : {}), ...(leadId ? { leadId } : {}) }
      const name = opportunity?.name ?? lead?.company_name ?? ''
      const subjectOf = (kind: ActivityKind) => [KIND_NAMES[kind], name].filter(Boolean).join(': ').slice(0, 200)
      let activity = planned
        ? toActivity(planned)
        : await commands().dispatch(CreateActivity, { kind: input.kind, subject: subjectOf(input.kind), dueOn: today, ...(me ? { ownerId: me } : {}), ...links, ...(input.durationMin !== undefined ? { durationMin: input.durationMin } : {}), outcome })
      const version = await t.activities.updateVersioned({ id: activity.id }, activity.version, {
        kind: input.kind,
        outcome,
        result: input.result,
        ...(input.durationMin !== undefined ? { duration_min: input.durationMin } : {}),
        // Sahipsiz aktivite, yapanın olur.
        ...(planned && !planned.owner_id ? { owner_id: me } : {}),
        updated_at: ctx.now().toISOString(),
      })
      activity = await commands().dispatch(CompleteActivity, { id: activity.id, version })

      // 2. Kaydın kendisi: sahipsizse görüşen üstlenir, görüşülen yeni aday ilerler
      if (opportunity && open && !opportunity.owner_id && me) {
        const patch = { owner_id: me, updated_at: ctx.now().toISOString() }
        const after = { ...opportunity, ...patch, version: await t.opportunities.updateVersioned({ id: opportunity.id }, opportunity.version, patch) }
        ctx.audit.resource('crm.opportunity', after.id, opportunityChanges(opportunity, after))
      } else if (opportunity) ctx.audit.resource('crm.opportunity', opportunity.id)
      if (lead) {
        let after = lead
        if (open && !lead.owner_id && me) {
          const patch = { owner_id: me, updated_at: ctx.now().toISOString() }
          after = { ...after, ...patch, version: await t.leads.updateVersioned({ id: lead.id }, lead.version, patch) }
        }
        if (lead.status === 'new' && input.result === 'reached' && input.kind !== 'task' && (await ctx.can('crm.lead.contact'))) after = await applyLeadStep({ table: t.leads, actions }, ctx, after, 'contact')
        ctx.audit.resource('crm.lead', lead.id, leadChanges(lead, after))
      }
      if (!lead && !opportunity) ctx.audit.resource('crm.activity', activity.id)

      // 3. Sonraki adım; kapanmış kayda da planlanabilir (teslim sonrası arama)
      const next = input.next
        ? await commands().dispatch(CreateActivity, {
            kind: input.next.kind,
            subject: input.next.subject || subjectOf(input.next.kind),
            dueOn: input.next.dueOn,
            ...(input.next.dueTime ? { dueTime: input.next.dueTime } : {}),
            ...(ownerId ? { ownerId } : {}),
            ...links,
          })
        : null
      return { activity, next }
    },
  }
}

const ignoreHidden = (planned: ActivityRow | undefined) => (error: unknown): undefined => {
  if (planned && error instanceof NotFoundError) return undefined
  throw error
}
