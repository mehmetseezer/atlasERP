/** Bakım · İş emri ekranındaki kontrol, parça ve işçilik formları. Hata aynı ekranda gösterilir. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AddWorkOrderLabor,
  AddWorkOrderPart,
  CreateFollowUpWorkOrder,
  GetWorkOrder,
  IssueWorkOrderPart,
  RemoveWorkOrderLabor,
  RemoveWorkOrderPart,
  ReturnWorkOrderPart,
  SaveWorkOrderChecks,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { showFailure } from './work-order.controller.ts'

/** Satırlardaki alanların ayrı hata yeri yok: metinleri mesajda birleşir. */
function rowFailure(error: unknown): FormFailure {
  const { message, fields } = formFailure(error)
  const texts = [...new Set(Object.values(fields))]
  return { message: texts.length ? `${texts.join('; ')}.` : message, fields: {} }
}

const onOrder = (run: (ctx: HttpRequestContext, id: string) => Promise<unknown>) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const id = ctx.params.id!
  try {
    await run(ctx, id)
    return respond.redirect(`${ctx.url('work-orders.show', { id })}?saved=1`)
  } catch (error) {
    const failure = rowFailure(error)
    return showFailure(ctx, await ctx.queries.ask(GetWorkOrder, { id }), failure)
  }
}

/** Alan adları answer_<madde> ve note_<madde> biçimindedir. */
export const saveChecks = onOrder((ctx, id) =>
  ctx.commands.dispatch(SaveWorkOrderChecks, {
    id,
    answers: Object.keys(ctx.body)
      .filter((key) => key.startsWith('note_'))
      .map((key) => ({ checkId: key.slice(5), answer: str(ctx.body[`answer_${key.slice(5)}`]).trim(), note: str(ctx.body[key]) })),
  })
)

export const parts = onOrder((ctx, id) => {
  const text = (name: string) => str(ctx.body[name]).trim()
  const [partId, qty] = [text('partId'), text('qty')]
  const action = text('action')
  if (action === 'issue')
    return ctx.commands.dispatch(IssueWorkOrderPart, {
      id,
      partId,
      qty,
      ...(text('warehouseId') ? { warehouseId: text('warehouseId') } : {}),
      ...(text('unitCost') ? { unitCost: text('unitCost') } : {}),
    })
  if (action === 'return') return ctx.commands.dispatch(ReturnWorkOrderPart, { id, partId, qty, ...(text('lot') ? { lot: text('lot') } : {}) })
  if (action === 'remove') return ctx.commands.dispatch(RemoveWorkOrderPart, { id, partId })
  return ctx.commands.dispatch(AddWorkOrderPart, {
    id,
    qty,
    ...(text('variantId') ? { variantId: text('variantId') } : {}),
    ...(text('partName') ? { partName: text('partName') } : {}),
  })
})

export const labor = onOrder((ctx, id) => {
  if (str(ctx.body.action) === 'remove') return ctx.commands.dispatch(RemoveWorkOrderLabor, { id, laborId: str(ctx.body.laborId) })
  const note = str(ctx.body.note)
  return ctx.commands.dispatch(AddWorkOrderLabor, { id, workedOn: str(ctx.body.workedOn), minutes: Number(str(ctx.body.minutes)), ...(str(ctx.body.userId) ? { userId: str(ctx.body.userId) } : {}), ...(note ? { note } : {}) })
})

export async function followUp(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    const order = await ctx.commands.dispatch(CreateFollowUpWorkOrder, { id })
    return respond.redirect(`${ctx.url('work-orders.show', { id: order.id })}?saved=1`)
  } catch (error) {
    const failure = rowFailure(error)
    return showFailure(ctx, await ctx.queries.ask(GetWorkOrder, { id }), failure)
  }
}
