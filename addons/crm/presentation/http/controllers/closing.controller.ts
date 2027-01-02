/** Müşteri ilişkileri · Nedeniyle kapatma: fırsat kaybedildi, aday elendi (ADR-0084). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CloseLostOpportunity, GetLead, GetOpportunity, ListLostReasons, ListOpenQuotes, RejectLead } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

interface Page {
  kind: 'lead' | 'opportunity'
  number: string
  name: string
  version: number
  values: Record<string, string>
  reasons?: ReadonlyArray<{ value: string; label: string }>
  quotes?: ReadonlyArray<{ id: string; number: string }>
  links: { back: string; action: string; reasons: string }
}
const page = (p: Page, failure?: FormFailure) => respond.view('crm::follow-ups/close', { reasons: [], quotes: [], ...p, failure: failure ?? null }, failure ? 422 : 200)

async function reasonOptions(ctx: HttpRequestContext) {
  try {
    return (await ctx.queries.ask(ListLostReasons, {})).map((r) => ({ value: r.id, label: r.name }))
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

async function opportunityPage(ctx: HttpRequestContext, values: Record<string, string>, failure?: FormFailure): Promise<HttpResponse> {
  const id = ctx.params.id!
  const record = await ctx.queries.ask(GetOpportunity, { id })
  const [reasons, quotes, canSetUp] = await Promise.all([reasonOptions(ctx), ctx.queries.ask(ListOpenQuotes, { opportunityId: id }), ctx.can('crm.lost-reason.create')])
  return page(
    {
      kind: 'opportunity', number: record.number, name: record.name, version: record.version, reasons, quotes,
      values: { lostReasonId: record.lostReasonId ?? '', lostNote: record.lostNote, ...values },
      links: { back: ctx.url('opportunities.show', { id }), action: ctx.url('opportunities.close', { id }), reasons: !reasons.length && canSetUp ? ctx.url('lost-reasons.index') : '' },
    },
    failure
  )
}
export const loseOpportunity = (ctx: HttpRequestContext) => opportunityPage(ctx, {})
export async function storeLost(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { lostReasonId: str(ctx.body.lostReasonId), lostNote: str(ctx.body.lostNote) }
  try {
    await ctx.commands.dispatch(CloseLostOpportunity, { id: ctx.params.id!, version: Number(ctx.body.version), ...values })
    return respond.redirect(`${ctx.url('opportunities.show', { id: ctx.params.id! })}?saved=1`)
  } catch (error) {
    return opportunityPage(ctx, values, formFailure(error))
  }
}

async function leadPage(ctx: HttpRequestContext, values: Record<string, string>, failure?: FormFailure): Promise<HttpResponse> {
  const id = ctx.params.id!
  const record = await ctx.queries.ask(GetLead, { id })
  return page(
    { kind: 'lead', number: record.number, name: record.title || __('Aday'), version: record.version, values: { reason: record.disqualifyReason, ...values }, links: { back: ctx.url('leads.show', { id }), action: ctx.url('leads.close', { id }), reasons: '' } },
    failure
  )
}
export const rejectLead = (ctx: HttpRequestContext) => leadPage(ctx, {})
export async function storeRejected(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { reason: str(ctx.body.reason) }
  try {
    await ctx.commands.dispatch(RejectLead, { id: ctx.params.id!, version: Number(ctx.body.version), ...values })
    return respond.redirect(`${ctx.url('leads.show', { id: ctx.params.id! })}?saved=1`)
  } catch (error) {
    return leadPage(ctx, values, formFailure(error))
  }
}
