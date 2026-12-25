/** Üretim · İş emri ekranındaki atölye işlemleri: operasyon, tüketim, üretim bildirimi ve yeniden rezervasyon. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ConsumeWorkOrderMaterials,
  FinishOperation,
  GetWorkOrder,
  PauseOperation,
  ReportProduction,
  ReserveWorkOrderMaterials,
  StartOperation,
  type WorkOrderDto,
} from '../../../contracts/index.ts'
import { formFailure, str } from '../form-errors.ts'
import type { ProductionValues } from './work-order-production.view.ts'
import { showFailure } from './work-order.controller.ts'

/** Komutu çalıştırır; hata iş emri ekranında, girilen değerlerle birlikte gösterilir. */
async function run(
  ctx: HttpRequestContext,
  dispatch: (ref: { id: string; version: number }) => Promise<WorkOrderDto>,
  given: ProductionValues = {}
): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await dispatch({ id, version: Number(ctx.body.version) })
    return respond.redirect(`${ctx.url('work-orders.show', { id })}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    // Satır hatalarının formda ayrı yeri yok: metinleri mesajda birleşir.
    const rows = Object.entries(failure.fields).filter(([path]) => path === 'lines' || path.startsWith('lines.') || path === 'qtyDone' || path === 'qtyScrap')
    const message = rows.length ? `${[...new Set(rows.map(([, text]) => text))].join('; ')}.` : failure.message
    return showFailure(ctx, await ctx.queries.ask(GetWorkOrder, { id }), { ...failure, message }, given)
  }
}

export async function operation(ctx: HttpRequestContext): Promise<HttpResponse> {
  const operationId = str(ctx.body.operationId)
  const action = str(ctx.body.action)
  return run(ctx, (ref) => {
    if (action === 'start') return ctx.commands.dispatch(StartOperation, { ...ref, operationId })
    if (action === 'pause') return ctx.commands.dispatch(PauseOperation, { ...ref, operationId })
    const [qtyDone, qtyScrap] = [str(ctx.body.qtyDone), str(ctx.body.qtyScrap)]
    return ctx.commands.dispatch(FinishOperation, { ...ref, operationId, ...(qtyDone ? { qtyDone } : {}), ...(qtyScrap ? { qtyScrap } : {}) })
  })
}

export async function reportOutput(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const given = { qty: str(b.qty), scrap: str(b.scrap), date: str(b.date), lotNo: str(b.lotNo), serials: str(b.serials), note: str(b.note) }
  const serials = given.serials.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)
  return run(
    ctx,
    (ref) =>
      ctx.commands.dispatch(ReportProduction, {
        ...ref,
        qty: given.qty || '0',
        ...(given.scrap ? { scrap: given.scrap } : {}),
        ...(given.date ? { date: given.date } : {}),
        ...(given.lotNo ? { lotNo: given.lotNo } : {}),
        ...(serials.length ? { serials } : {}),
        ...(given.note ? { note: given.note } : {}),
      }),
    given
  )
}

export async function consume(ctx: HttpRequestContext): Promise<HttpResponse> {
  const lines = Object.entries(ctx.body).flatMap(([key, value]) => (key.startsWith('use_') && str(value).trim() ? [{ materialId: key.slice(4), qty: str(value).trim() }] : []))
  const extra = { variantId: str(ctx.body.extraVariantId), qty: str(ctx.body.extraQty).trim() }
  const reason = str(ctx.body.reason)
  return run(
    ctx,
    (ref) =>
      ctx.commands.dispatch(ConsumeWorkOrderMaterials, {
        ...ref,
        lines: [...lines, ...(extra.variantId || extra.qty ? [{ qty: extra.qty, ...(extra.variantId ? { variantId: extra.variantId } : {}) }] : [])],
        ...(reason ? { reason } : {}),
      }),
    { reason }
  )
}

export const reserve = (ctx: HttpRequestContext) => run(ctx, (ref) => ctx.commands.dispatch(ReserveWorkOrderMaterials, ref))
