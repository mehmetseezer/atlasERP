/** Nedeniyle kapatma (ADR-0084): kaybedilen fırsat ve elenen aday tek adımda, nedeni yazılarak kapanır. */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { CloseLostOpportunity, LeadMachine, ListOpenQuotes, OpportunityMachine, RejectLead, type LeadDto, type OpportunityDetailDto } from '../contracts/index.ts'
import { applyLeadStep, leadChanges, toLead, visibleLead, type LeadActions } from './lead.ts'
import { applyOpportunityStep, opportunityChanges, toOpportunity, visibleOpportunity, type OpportunityActions } from './opportunity.ts'
import { findOpportunityLines } from './opportunity-line.ts'
import type { CrmTables } from './tables.ts'
import type { TeamDirectory } from './team-directory.ts'

/** Fırsatın satışta açık kalan teklifleri; görme izni yoksa boş */
export type OpenQuotes = (opportunityId: string) => Promise<ReadonlyArray<{ readonly id: string; readonly number: string }>>

export function closingCommandHandlers(t: Pick<CrmTables, 'leads' | 'opportunities' | 'opportunityLines' | 'lostReasons'>, teams: TeamDirectory, leadActions: LeadActions, opportunityActions: OpportunityActions) {
  const lose: CommandHandlerRegistration<{ id: string; version: number; lostReasonId: string; lostNote?: string }, OpportunityDetailDto> = {
    command: CloseLostOpportunity,
    access: { permission: 'crm.opportunity.lose' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const lostReasonId = r.text('lostReasonId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
      const lostNote = r.text('lostNote', { max: 2000 }) ?? ''
      r.done()
      return { id, version, lostReasonId, lostNote }
    },
    async handle(input, ctx) {
      const before = await t.opportunities.lockForUpdate({ id: input.id })
      if (!before || !(await visibleOpportunity(ctx, teams))(before)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      if (!(OpportunityMachine.editable as readonly string[]).includes(before.status)) throw new ValidationError(__('Bu fırsat zaten kapanmış.'), [])
      if (!(await t.lostReasons.findOne({ id: input.lostReasonId }))) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'lostReasonId', message: __('kayıt bulunamadı') }])
      const patch = { lost_reason_id: input.lostReasonId, lost_note: input.lostNote ?? '', updated_at: ctx.now().toISOString() }
      const version = await t.opportunities.updateVersioned({ id: before.id }, input.version, patch)
      const after = await applyOpportunityStep({ table: t.opportunities, lines: t.opportunityLines, actions: opportunityActions }, ctx, { ...before, ...patch, version }, 'lose')
      ctx.audit.resource('crm.opportunity', before.id, opportunityChanges(before, after))
      return { ...toOpportunity(after), lines: await findOpportunityLines(t.opportunityLines, after.id) }
    },
  }

  const reject: CommandHandlerRegistration<{ id: string; version: number; reason: string }, LeadDto> = {
    command: RejectLead,
    access: { permission: 'crm.lead.disqualify' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const reason = r.text('reason', { required: true, max: 2000 }) ?? ''
      r.done()
      return { id, version, reason }
    },
    async handle(input, ctx) {
      const before = await t.leads.lockForUpdate({ id: input.id })
      if (!before || !(await visibleLead(ctx, teams))(before)) throw new NotFoundError(__('Aday bulunamadı.'))
      if (!(LeadMachine.editable as readonly string[]).includes(before.status)) throw new ValidationError(__('Bu aday zaten kapanmış.'), [])
      const patch = { disqualify_reason: input.reason, updated_at: ctx.now().toISOString() }
      const version = await t.leads.updateVersioned({ id: before.id }, input.version, patch)
      const after = await applyLeadStep({ table: t.leads, actions: leadActions }, ctx, { ...before, ...patch, version }, 'disqualify')
      ctx.audit.resource('crm.lead', before.id, leadChanges(before, after))
      return toLead(after)
    },
  }
  return [lose, reject]
}

/** Kapatma ekranındaki uyarı: kaybedilen fırsatın teklifi müşteride açık kalmasın. */
export function openQuoteQueryHandler(table: CrmTables['opportunities'], teams: TeamDirectory, quotes: OpenQuotes): QueryHandlerRegistration<{ opportunityId: string }, ReadonlyArray<{ id: string; number: string }>> {
  return {
    query: ListOpenQuotes,
    access: { permission: 'crm.opportunity.read' },
    validate(input) {
      const r = new InputReader(input)
      const opportunityId = r.text('opportunityId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { opportunityId }
    },
    async handle({ opportunityId }, ctx) {
      const row = await table.findOne({ id: opportunityId })
      if (!row || !(await visibleOpportunity(ctx, teams))(row)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      return quotes(opportunityId)
    },
  }
}
