/**
 * Cari kartındaki "Risk" bölümü: kredi limiti ve risk durumu (izin: contacts.partner.risk).
 */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPartner,
  SetPartnerCreditLimit,
  SetPartnerRiskStatus,
  type RiskStatusDto,
} from '../../../contracts/index.ts'
import { formFailure, str } from '../form-errors.ts'
import { missingAs, partnerForm } from './partners.controller.ts'

async function fail(ctx: HttpRequestContext, error: unknown): Promise<HttpResponse> {
  const creditFailure = formFailure(error)
  const partner = await ctx.queries.ask(GetPartner, { id: ctx.params.id! }).catch(missingAs)
  if (!partner) return respond.redirect(ctx.url('partners.index'))
  const creditValues = {
    creditLimit: str(ctx.body.creditLimit) || (partner.creditLimit ?? ''),
    currency: str(ctx.body.currency) || (partner.creditLimitCurrency ?? 'TRY'),
    status: str(ctx.body.status) || partner.riskStatus,
    reason: str(ctx.body.reason),
  }
  return partnerForm(ctx, { partner, values: { ...partner } }, { creditFailure, creditValues }, 422)
}

const back = (ctx: HttpRequestContext) =>
  respond.redirect(`${ctx.url('partners.show', { id: ctx.params.id! })}?saved=risk#risk`)

export async function credit(ctx: HttpRequestContext): Promise<HttpResponse> {
  const creditLimit = str(ctx.body.creditLimit)
  try {
    await ctx.commands.dispatch(SetPartnerCreditLimit, {
      id: ctx.params.id!,
      ...(creditLimit ? { creditLimit, currency: str(ctx.body.currency) } : {}),
    })
    return back(ctx)
  } catch (error) {
    return fail(ctx, error)
  }
}

export async function risk(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(SetPartnerRiskStatus, {
      id: ctx.params.id!,
      status: str(ctx.body.status) as RiskStatusDto,
      reason: str(ctx.body.reason),
    })
    return back(ctx)
  } catch (error) {
    return fail(ctx, error)
  }
}
