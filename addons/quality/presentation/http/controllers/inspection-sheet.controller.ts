/** Kalite · Ölçüm girişi ve muayenedeki malı karantinaya alma. Hata aynı ekranda gösterilir. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { FillInspectionResults, GetInspection, HoldInspection, SaveInspectionResults } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'
import { rowFailure } from '../outside.ts'
import { showFailure } from './inspection.controller.ts'

const onInspection = (run: (ctx: HttpRequestContext, id: string) => Promise<unknown>) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const id = ctx.params.id!
  const page = Number(ctx.query.sheet) || 1
  try {
    await run(ctx, id)
    return respond.redirect(`${ctx.url('inspections.show', { id })}?saved=1${page > 1 ? `&sheet=${page}` : ''}`)
  } catch (error) {
    const failure = rowFailure(error)
    return showFailure(ctx, await ctx.queries.ask(GetInspection, { id }), failure, ctx.body)
  }
}

/** Alan adları r_<özellik>_<numune> ve tool_<özellik> biçimindedir. */
export const saveResults = onInspection(async (ctx, id) => {
  const names = Object.keys(ctx.body)
  await ctx.commands.dispatch(SaveInspectionResults, {
    id,
    results: names.flatMap((name) => {
      const [, characteristicId, sampleNo] = /^r_(\w+)_(\d+)$/.exec(name) ?? []
      return characteristicId ? [{ characteristicId, sampleNo: Number(sampleNo), value: str(ctx.body[name]).trim() }] : []
    }),
    instruments: names.flatMap((name) => (name.startsWith('tool_') ? [{ characteristicId: name.slice(5), ...(str(ctx.body[name]) ? { instrumentId: str(ctx.body[name]) } : {}) }] : [])),
  })
  if (str(ctx.body.action) === 'fill') await ctx.commands.dispatch(FillInspectionResults, { id })
})

export const hold = onInspection((ctx, id) => ctx.commands.dispatch(HoldInspection, { id }))
