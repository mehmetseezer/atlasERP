/** Destek · Bilete yanıt, iç not ve gönderilemeyen yanıtın yeniden gönderilmesi. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ReplyTicket, ResendMessage, type ReplyStatus } from '../../../contracts/index.ts'
import { flag, formFailure, str } from '../form-errors.ts'
import { ticketPage } from './ticket.controller.ts'

const back = (ctx: HttpRequestContext) => respond.redirect(`${ctx.url('tickets.show', { id: ctx.params.id! })}?saved=1`)

export async function reply(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [body, status] = [str(ctx.body.body), str(ctx.body.status)]
  try {
    await ctx.commands.dispatch(ReplyTicket, { id: ctx.params.id!, body, internal: flag(ctx.body.internal), ...(status ? { status: status as ReplyStatus } : {}) })
    return back(ctx)
  } catch (error) {
    return ticketPage(ctx, { failure: formFailure(error), reply: { body, status } }, 422)
  }
}

export async function resend(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(ResendMessage, { messageId: ctx.params.messageId! })
    return back(ctx)
  } catch (error) {
    return ticketPage(ctx, { failure: formFailure(error) }, 422)
  }
}
