/** Müşteri ilişkileri · Adaydan fırsata ve teklife tek adımda geçiş (ADR-0084). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ConvertLeadToOpportunity, FindLeadDuplicates, GetLead, LeadMachine, ListLeadLinkChoices, ListStages } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { lineInputs, lineScreen, readLines, type LineValues } from './opportunity-line.ts'

interface Values {
  partnerId: string
  companyName: string
  taxNumber: string
  taxOfficeId: string
  name: string
  stageId: string
  expectedRevenue: string
  expectedClose: string
  lines: LineValues[]
}
async function readable<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

async function page(ctx: HttpRequestContext, given?: Values, failure?: FormFailure): Promise<HttpResponse> {
  const id = ctx.params.id!
  const lead = await ctx.queries.ask(GetLead, { id })
  if (!(LeadMachine.editable as readonly string[]).includes(lead.status)) return respond.redirect(ctx.url('leads.show', { id }))
  const [partners, taxOffices, stages, { matches }, canQuote, canSetUp] = await Promise.all([
    readable(() => ctx.queries.ask(ListLeadLinkChoices, { source: 'contactsPartner' })),
    readable(() => ctx.queries.ask(ListLeadLinkChoices, { source: 'baseTaxOffice' })),
    readable(async () => [...(await ctx.queries.ask(ListStages, {}))].sort((a, b) => a.sequence - b.sequence)),
    ctx.queries.ask(FindLeadDuplicates, { id }),
    ctx.can('crm.opportunity.quote'),
    ctx.can('crm.stage.create'),
  ])
  const values: Values = given ?? {
    partnerId: lead.partnerId ?? '',
    companyName: lead.companyName,
    taxNumber: lead.taxNumber,
    taxOfficeId: lead.taxOfficeId ?? '',
    name: lead.title,
    stageId: lead.stageId ?? stages[0]?.id ?? '',
    expectedRevenue: '',
    expectedClose: '',
    lines: [],
  }
  return respond.view(
    'crm::leads/convert',
    {
      lead,
      values,
      failure: failure ?? null,
      // Var olan cariyi seçmek ikinci kart açılmasını önler; karar kullanıcınındır.
      matches: values.partnerId ? [] : matches.filter((m) => m.type === 'partner').map((m) => ({ text: [m.code, m.name].filter(Boolean).join(' · '), reasons: m.reasons.join(', ') })),
      needs: stages.filter((s) => s.requiresRevenue || s.requiresClose).map((s) => s.name),
      options: { partnerId: partners, taxOfficeId: taxOffices, stageId: stages.map((s) => ({ value: s.id, label: s.name })) },
      editable: true,
      totals: null,
      lines: await lineScreen(ctx, values.lines, [], true),
      canQuote,
      links: { back: ctx.url('leads.show', { id }), index: ctx.url('leads.index'), action: ctx.url('leads.to-opportunity', { id }), stages: !stages.length && canSetUp ? ctx.url('stages.index') : '' },
      version: lead.version,
    },
    failure ? 422 : 200
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx)

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const v: Values = {
    partnerId: str(b.partnerId),
    companyName: str(b.companyName),
    taxNumber: str(b.taxNumber),
    taxOfficeId: str(b.taxOfficeId),
    name: str(b.name),
    stageId: str(b.stageId),
    expectedRevenue: str(b.expectedRevenue),
    expectedClose: str(b.expectedClose),
    lines: readLines(ctx),
  }
  const quote = str(b.intent) === 'quote'
  const { lines, ...fields } = v
  try {
    const opportunity = await ctx.commands.dispatch(ConvertLeadToOpportunity, {
      id: ctx.params.id!,
      version: Number(b.version),
      name: v.name,
      stageId: v.stageId,
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value)),
      lines: lineInputs(lines),
      quote,
    })
    return respond.redirect(quote && opportunity.quotationId ? `/sales/quotations/${opportunity.quotationId}` : `${ctx.url('opportunities.show', { id: opportunity.id })}?saved=1`)
  } catch (error) {
    if (error instanceof AuthorizationError)
      return page(ctx, v, { message: quote ? __('Cari, fırsat ya da teklif açma izniniz eksik. Yöneticinize danışın.') : __('Cari ya da fırsat açma izniniz eksik. Yöneticinize danışın.'), fields: {} })
    return page(ctx, v, formFailure(error))
  }
}
