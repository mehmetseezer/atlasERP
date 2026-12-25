/** Kalite · Uygunsuzluktaki malı karantinaya alma ve DÖF açma. Hata aynı ekranda gösterilir. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetNcr, HoldNcr, OpenNcrCapa } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'
import { rowFailure } from '../outside.ts'
import { showFailure } from './ncr.controller.ts'

const onNcr = (run: (ctx: HttpRequestContext, id: string) => Promise<string>) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const id = ctx.params.id!
  try {
    return respond.redirect(await run(ctx, id))
  } catch (error) {
    const failure = rowFailure(error)
    return showFailure(ctx, await ctx.queries.ask(GetNcr, { id }), failure)
  }
}

export const hold = onNcr(async (ctx, id) => {
  const warehouseId = str(ctx.body.warehouseId)
  await ctx.commands.dispatch(HoldNcr, { id, ...(warehouseId ? { warehouseId } : {}) })
  return `${ctx.url('ncrs.show', { id })}?saved=1`
})

export const openCapa = onNcr(async (ctx, id) => {
  const { capaId } = await ctx.commands.dispatch(OpenNcrCapa, { id })
  return ctx.url('capas.show', { id: capaId })
})
