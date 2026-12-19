/** Cariler · Birleştirme (iş kuralı 7) ve KVKK anonimleştirme (iş kuralı 9) ekranları. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { AnonymizePartner, GetPartner, ListPartners, MergePartners } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

async function mergePage(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; keepId?: string; reason?: string } = {},
  status?: number
): Promise<HttpResponse> {
  const partner = await ctx.queries.ask(GetPartner, { id: ctx.params.id! })
  const others = (await ctx.queries.ask(ListPartners, {})).filter((p) => p.id !== partner.id && p.isActive)
  return respond.view(
    'contacts::partners/merge',
    {
      partner,
      options: others.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}`, sublabel: p.taxId })),
      keepId: extra.keepId ?? '',
      reason: extra.reason ?? '',
      ...(extra.failure ? { failure: extra.failure } : {}),
      links: {
        show: ctx.url('partners.show', { id: partner.id }),
        action: ctx.url('partners.merge.store', { id: partner.id }),
      },
    },
    status
  )
}

export const merge = (ctx: HttpRequestContext) => mergePage(ctx)

export async function mergeStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const keepId = str(ctx.body.keepId)
  const reason = str(ctx.body.reason)
  try {
    const kept = await ctx.commands.dispatch(MergePartners, {
      keepId,
      mergeId: ctx.params.id!,
      ...(reason ? { reason } : {}),
    })
    return respond.redirect(`${ctx.url('partners.show', { id: kept.id })}?saved=merged`)
  } catch (error) {
    return mergePage(ctx, { failure: formFailure(error), keepId, reason }, 422)
  }
}

async function anonymizePage(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; reason?: string } = {},
  status?: number
): Promise<HttpResponse> {
  const partner = await ctx.queries.ask(GetPartner, { id: ctx.params.id! })
  return respond.view(
    'contacts::partners/anonymize',
    {
      partner,
      reason: extra.reason ?? '',
      ...(extra.failure ? { failure: extra.failure } : {}),
      links: {
        show: ctx.url('partners.show', { id: partner.id }),
        action: ctx.url('partners.anonymize.store', { id: partner.id }),
      },
    },
    status
  )
}

export const anonymize = (ctx: HttpRequestContext) => anonymizePage(ctx)

export async function anonymizeStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const reason = str(ctx.body.reason)
  try {
    await ctx.commands.dispatch(AnonymizePartner, { id: ctx.params.id!, reason })
    return respond.redirect(`${ctx.url('partners.show', { id: ctx.params.id! })}?saved=anonymized`)
  } catch (error) {
    return anonymizePage(ctx, { failure: formFailure(error), reason }, 422)
  }
}
