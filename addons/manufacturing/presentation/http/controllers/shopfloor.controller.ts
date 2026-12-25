/** Üretim · Atölye işlemleri: operasyon, tüketim, üretim bildirimi ve yeniden rezervasyon. İş emri ekranı ve atölye ekranı aynı formları gönderir. */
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
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import type { ProductionValues } from './work-order-production.view.ts'
import { showFailure } from './work-order.controller.ts'

export interface ShopfloorCommand {
  /** Hatadan sonra formda dolu kalan değerler */
  readonly given: ProductionValues
  run(): Promise<WorkOrderDto>
}
/** `operatorId`: atölye ekranında kartıyla tanınan operatör; formdan okunmaz */
export type ReadShopfloorCommand = (ctx: HttpRequestContext, operatorId?: string) => ShopfloorCommand

const refOf = (ctx: HttpRequestContext) => ({ id: ctx.params.id!, version: Number(ctx.body.version) })

/** Satır hatalarının formda ayrı yeri yok: metinleri mesajda birleşir. */
export function shopfloorFailure(error: unknown): FormFailure {
  const failure = formFailure(error)
  const rows = Object.entries(failure.fields).filter(([path]) => path === 'lines' || path.startsWith('lines.') || path === 'qtyDone' || path === 'qtyScrap')
  return { ...failure, message: rows.length ? `${[...new Set(rows.map(([, text]) => text))].join('; ')}.` : failure.message }
}

export const operationCommand: ReadShopfloorCommand = (ctx, operatorId) => ({
  given: {},
  run() {
    const input = { ...refOf(ctx), ...(operatorId ? { operatorId } : {}), operationId: str(ctx.body.operationId) }
    const action = str(ctx.body.action)
    if (action === 'start') return ctx.commands.dispatch(StartOperation, input)
    if (action === 'pause') return ctx.commands.dispatch(PauseOperation, input)
    const [qtyDone, qtyScrap] = [str(ctx.body.qtyDone), str(ctx.body.qtyScrap)]
    return ctx.commands.dispatch(FinishOperation, { ...input, ...(qtyDone ? { qtyDone } : {}), ...(qtyScrap ? { qtyScrap } : {}) })
  },
})

export const reportCommand: ReadShopfloorCommand = (ctx, operatorId) => {
  const b = ctx.body
  const given = { qty: str(b.qty), scrap: str(b.scrap), date: str(b.date), lotNo: str(b.lotNo), serials: str(b.serials), note: str(b.note) }
  const serials = given.serials.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)
  return {
    given,
    run: () =>
      ctx.commands.dispatch(ReportProduction, {
        ...refOf(ctx),
        ...(operatorId ? { operatorId } : {}),
        qty: given.qty || '0',
        ...(given.scrap ? { scrap: given.scrap } : {}),
        ...(given.date ? { date: given.date } : {}),
        ...(given.lotNo ? { lotNo: given.lotNo } : {}),
        ...(serials.length ? { serials } : {}),
        ...(given.note ? { note: given.note } : {}),
      }),
  }
}

export const consumeCommand: ReadShopfloorCommand = (ctx) => {
  const lines = Object.entries(ctx.body).flatMap(([key, value]) => (key.startsWith('use_') && str(value).trim() ? [{ materialId: key.slice(4), qty: str(value).trim() }] : []))
  const extra = { variantId: str(ctx.body.extraVariantId), qty: str(ctx.body.extraQty).trim() }
  const reason = str(ctx.body.reason)
  return {
    given: { reason },
    run: () =>
      ctx.commands.dispatch(ConsumeWorkOrderMaterials, {
        ...refOf(ctx),
        lines: [...lines, ...(extra.variantId || extra.qty ? [{ qty: extra.qty, ...(extra.variantId ? { variantId: extra.variantId } : {}) }] : [])],
        ...(reason ? { reason } : {}),
      }),
  }
}

/** İş emri ekranından gelen işlem; hata aynı ekranda, girilen değerlerle birlikte gösterilir. */
export const onWorkOrder = (read: ReadShopfloorCommand) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const id = ctx.params.id!
  const command = read(ctx)
  try {
    await command.run()
    return respond.redirect(`${ctx.url('work-orders.show', { id })}?saved=1`)
  } catch (error) {
    const failure = shopfloorFailure(error)
    return showFailure(ctx, await ctx.queries.ask(GetWorkOrder, { id }), failure, command.given)
  }
}

export const operation = onWorkOrder(operationCommand)
export const reportOutput = onWorkOrder(reportCommand)
export const consume = onWorkOrder(consumeCommand)
export const reserve = onWorkOrder((ctx) => ({ given: {}, run: () => ctx.commands.dispatch(ReserveWorkOrderMaterials, refOf(ctx)) }))
