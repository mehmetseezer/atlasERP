/**
 * Perakende satış · Kasa ekranı. Sayfa bir kez açılır; satış, iade ve vardiya işlemleri JSON uçlarıyla yapılır
 * (packages/ui/js/components/pos_terminal.js). Bağlantı kesilince satışlar tarayıcıda bekler ve `sync` ile aktarılır.
 */
import { AtlasError, AuthorizationError, ConflictError, DomainError, InfrastructureError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AddCashMove,
  CheckGiftCard,
  DiscardParked,
  FindReturnable,
  FindTerminalPartners,
  GetShiftDetail,
  GetTerminal,
  GetTerminalCatalog,
  ListTerminalRegisters,
  OpenShift,
  ParkSale,
  PriceCart,
  RegisterReturn,
  ReportLateSync,
  RequestApproval,
  SellGiftCard,
  type ApprovalPurpose,
  type CheckoutInput,
  type GiftCardSaleInput,
  type ParkInput,
  type ReceiptDto,
  type ReturnInput,
} from '../../../contracts/index.ts'
import { checkout, closeShift, syncSale } from '../../../application/checkout.ts'
import { str } from '../form-errors.ts'

const LATE_MS = 60 * 60_000
const MAX_SYNC = 50

const registerId = (ctx: HttpRequestContext) => ctx.params.registerId!
const receiptUrl = (ctx: HttpRequestContext, r: ReceiptDto) => ({ id: r.id, number: r.number, total: r.total, ecrReceiptNo: r.ecrReceiptNo, earchiveNo: r.earchiveNo, printUrl: ctx.url('receipts.print', { id: r.id }) })

/** Komut hatası → ekranın anlayacağı yanıt; beklenmeyen hata genel hata eşlemesine gider. */
function failure(error: unknown): { message: string; fields: Record<string, string>; uncertain?: true; status: number } {
  if (!(error instanceof AtlasError) || error instanceof InfrastructureError) throw error
  const fields: Record<string, string> = {}
  let { message } = error
  if (error instanceof ValidationError && error.issues.length) {
    for (const issue of error.issues) fields[issue.path] ??= issue.message
    if (message === 'Geçersiz girdi') message = `${[...new Set(Object.values(fields))].join('; ')}.`
  } else if (!(error instanceof ConflictError || error instanceof DomainError || error instanceof NotFoundError || error instanceof AuthorizationError || error instanceof ValidationError)) throw error
  return { message, fields, ...(error.details.uncertain ? { uncertain: true as const } : {}), status: error.httpStatus }
}
async function answer(run: () => Promise<unknown>): Promise<HttpResponse> {
  try {
    return respond.json((await run()) ?? { ok: true })
  } catch (error) {
    const { status, ...body } = failure(error)
    return respond.json(body, status)
  }
}
/** Gövdedeki alanlar komutun kendi doğrulamasından geçer; kasa adresten gelir. */
const input = <T>(ctx: HttpRequestContext) => {
  const { _csrf, ...body } = ctx.body
  return { ...body, registerId: registerId(ctx) } as T
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const registers = await ctx.queries.ask(ListTerminalRegisters, {})
  if (registers.length === 1) return respond.redirect(ctx.url('terminal.show', { registerId: registers[0]!.id }))
  return respond.view('pos::terminal/index', {
    registers: registers.map((r) => ({
      ...r,
      href: ctx.url('terminal.show', { registerId: r.id }),
      badge: r.shift ? { text: r.shift.mine ? __('Vardiyanız açık') : __('Başka kasiyerde'), variant: r.shift.mine ? 'success' : 'warning' } : { text: __('Vardiya kapalı'), variant: 'neutral' },
    })),
    links: { exit: ctx.url('workspace.index') },
  })
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [state, canOpen, canClose, canReturn, canPrint] = await Promise.all([
    ctx.queries.ask(GetTerminal, { registerId: registerId(ctx) }),
    ctx.can('pos.shift.open'),
    ctx.can('pos.shift.close'),
    ctx.can('pos.terminal.return'),
    ctx.can('pos.receipt.read'),
  ])
  return respond.view('pos::terminal/show', {
    title: `${state.store.name} · ${state.register.name}`,
    can: { open: canOpen, close: canClose, return: canReturn },
    config: { base: ctx.url('terminal.show', { registerId: state.register.id }), state, canPrint },
    links: { exit: ctx.url('workspace.index') },
  })
}

export const state = (ctx: HttpRequestContext) => answer(() => ctx.queries.ask(GetTerminal, { registerId: registerId(ctx) }))
export const catalog = (ctx: HttpRequestContext) => answer(() => ctx.queries.ask(GetTerminalCatalog, { registerId: registerId(ctx) }))
export const partners = (ctx: HttpRequestContext) => answer(() => ctx.queries.ask(FindTerminalPartners, { search: str(ctx.query.q) }))
export const giftCard = (ctx: HttpRequestContext) => answer(() => ctx.queries.ask(CheckGiftCard, { code: str(ctx.query.code) }))
export const returnable = (ctx: HttpRequestContext) => answer(() => ctx.queries.ask(FindReturnable, { registerId: registerId(ctx), number: str(ctx.query.number) }))
export const prices = (ctx: HttpRequestContext) => answer(() => ctx.queries.ask(PriceCart, input(ctx)))
export const shiftSummary = (ctx: HttpRequestContext) =>
  answer(async () => {
    const { shift } = await ctx.queries.ask(GetTerminal, { registerId: registerId(ctx) })
    if (!shift) throw new ConflictError(__('Bu kasada açık vardiya yok.'))
    return ctx.queries.ask(GetShiftDetail, { id: shift.id })
  })

export const checkoutSale = (ctx: HttpRequestContext) => answer(async () => receiptUrl(ctx, await checkout(ctx, input<CheckoutInput>(ctx))))
export const park = (ctx: HttpRequestContext) => answer(async () => receiptUrl(ctx, await ctx.commands.dispatch(ParkSale, input<ParkInput>(ctx))))
export const discard = (ctx: HttpRequestContext) => answer(() => ctx.commands.dispatch(DiscardParked, { id: str(ctx.body.id) }))
export const sellGiftCard = (ctx: HttpRequestContext) => answer(async () => receiptUrl(ctx, await ctx.commands.dispatch(SellGiftCard, input<GiftCardSaleInput>(ctx))))
export const registerReturn = (ctx: HttpRequestContext) => answer(async () => receiptUrl(ctx, await ctx.commands.dispatch(RegisterReturn, input<ReturnInput>(ctx))))
export const approve = (ctx: HttpRequestContext) =>
  answer(() => ctx.commands.dispatch(RequestApproval, { registerId: registerId(ctx), managerId: str(ctx.body.managerId), pin: str(ctx.body.pin), purpose: str(ctx.body.purpose) as ApprovalPurpose }))

export const openShift = (ctx: HttpRequestContext) => answer(() => ctx.commands.dispatch(OpenShift, { registerId: registerId(ctx), openingCash: str(ctx.body.openingCash) }))
export const cashMove = (ctx: HttpRequestContext) =>
  answer(() => ctx.commands.dispatch(AddCashMove, { shiftId: str(ctx.body.shiftId), direction: str(ctx.body.direction) as 'in' | 'out', amount: str(ctx.body.amount), reason: str(ctx.body.reason) }))
export const close = (ctx: HttpRequestContext) =>
  answer(async () => {
    const [zReportNo, note, approvalId] = [str(ctx.body.zReportNo), str(ctx.body.note), str(ctx.body.approvalId)]
    const { shift, warning } = await closeShift(ctx, {
      shiftId: str(ctx.body.shiftId),
      countedCash: str(ctx.body.countedCash),
      ...(zReportNo ? { zReportNo } : {}),
      ...(note ? { note } : {}),
      ...(approvalId ? { approvalId } : {}),
    })
    return { number: shift.number, difference: shift.difference, warning, url: ctx.url('shifts.show', { id: shift.id }) }
  })

/** Her satış ayrı kaydedilir: birinin hatası öbürlerini bekletmez (iş kuralı 8). */
export async function sync(ctx: HttpRequestContext): Promise<HttpResponse> {
  const sales = Array.isArray(ctx.body.sales) ? (ctx.body.sales as Array<Record<string, unknown>>).slice(0, MAX_SYNC) : []
  const results: Array<{ uuid: string; ok: boolean; number?: string; message?: string }> = []
  const late: string[] = []
  for (const sale of sales) {
    const uuid = str(sale?.uuid)
    const offlineAt = str(sale?.offlineAt)
    try {
      if (!offlineAt) throw new ValidationError(__('Satış saati eksik.'))
      const receipt = await syncSale(ctx, { ...sale, registerId: registerId(ctx), offlineAt } as unknown as CheckoutInput & { offlineAt: string })
      results.push({ uuid, ok: true, number: receipt.number })
      if (Date.now() - Date.parse(offlineAt) > LATE_MS) late.push(offlineAt)
    } catch (error) {
      results.push({ uuid, ok: false, message: failure(error).message })
    }
  }
  if (late.length) await ctx.commands.dispatch(ReportLateSync, { registerId: registerId(ctx), count: late.length, oldest: late.sort()[0]! })
  return respond.json({ results })
}
