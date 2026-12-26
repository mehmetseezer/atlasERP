/** Sabit kıymetler · Sayım satırları: etiket okutma, elle işaretleme, yer farkını transfere çevirme. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetCountLines, OpenCountTransfer, SaveCountLines, ScanCountAsset } from '../../../contracts/index.ts'
import { flag, formFailure, str } from '../form-errors.ts'
import { showFailure } from './count.controller.ts'

const run = (work: (ctx: HttpRequestContext, id: string) => Promise<string | void>) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const id = ctx.params.id!
  try {
    return respond.redirect((await work(ctx, id)) ?? `${ctx.url('counts.show', { id })}?saved=1`)
  } catch (error) {
    return showFailure(ctx, formFailure(error))
  }
}

export const scan = run(async (ctx, id) => {
  await ctx.commands.dispatch(ScanCountAsset, { id, code: str(ctx.body.code) })
})

/** Kutular found_<satır>, notlar note_<satır> adıyla gelir; işaretsiz kutu gönderilmez. */
export const save = run(async (ctx, id) => {
  const lines = (await ctx.queries.ask(GetCountLines, { id })).filter((l) => `note_${l.id}` in ctx.body)
  await ctx.commands.dispatch(SaveCountLines, {
    id,
    lines: lines.map((l) => ({ id: l.id, found: flag(ctx.body[`found_${l.id}`]), note: str(ctx.body[`note_${l.id}`]) })),
  })
})

export const transfer = run(async (ctx, id) => {
  const { transferId } = await ctx.commands.dispatch(OpenCountTransfer, { id })
  return ctx.url('transfers.show', { id: transferId })
})
