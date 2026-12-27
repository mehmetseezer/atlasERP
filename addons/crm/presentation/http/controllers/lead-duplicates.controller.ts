/** Aday ekranındaki mükerrer uyarısı ve "Bu cariye bağla" düğmesi. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { FindLeadDuplicates, LeadMachine, LinkLeadPartner, type LeadDto } from '../../../contracts/index.ts'

const VISIBLE = 5

export async function leadDuplicates(ctx: HttpRequestContext, record: LeadDto) {
  // Dönüşmüş ya da elenmiş adayda yapılacak iş kalmamıştır.
  if (!(LeadMachine.editable as readonly string[]).includes(record.status)) return null
  const [{ matches, hidden }, canUpdate] = await Promise.all([ctx.queries.ask(FindLeadDuplicates, { id: record.id }), ctx.can('crm.lead.update')])
  if (!matches.length && !hidden) return null
  return {
    items: matches.slice(0, VISIBLE).map((m) => ({
      text: `${m.type === 'partner' ? __('Cari') : __('Aday')}: ${[m.code, m.name].filter(Boolean).join(' · ')}`,
      reasons: __('aynı {reasons}', { reasons: m.reasons.join(', ') }),
      href: m.type === 'partner' ? `/contacts/partners/${m.id}` : ctx.url('leads.show', { id: m.id }),
      partnerId: m.type === 'partner' && canUpdate && !record.partnerId ? m.id : '',
    })),
    more: Math.max(0, matches.length - VISIBLE),
    hidden,
    action: ctx.url('leads.link-partner', { id: record.id }),
  }
}

export async function linkPartner(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  await ctx.commands.dispatch(LinkLeadPartner, { id, partnerId: String(ctx.body.partnerId ?? '') })
  return respond.redirect(`${ctx.url('leads.show', { id })}?saved=1`)
}
