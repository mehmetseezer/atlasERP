/** Bordro · Ücret pusulalarım: çalışanın kendisine dağıtılmış pusulaları (ADR-0085). */
import { dateText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetMySlip, ListMySlips, MarkMySlipViewed } from '../../../contracts/index.ts'
import { trMoney } from '../form-errors.ts'
import { slipView } from './slips.controller.ts'

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const slips = await ctx.queries.ask(ListMySlips, {})
  return respond.view('payroll::slips/mine', {
    linked: slips !== null,
    rows: (slips ?? []).map((s) => ({ href: ctx.url('my-slips.open', { id: s.id }), month: dateText(s.month), gross: trMoney(s.gross), payable: trMoney(s.payable) })),
  })
}
export async function open(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { company, ...slip } = await ctx.queries.ask(GetMySlip, { id: ctx.params.id! })
  await ctx.commands.dispatch(MarkMySlipViewed, { id: slip.id })
  return respond.view('payroll::slips/print', { company, slips: [slipView(slip)], back: ctx.url('my-slips.index') })
}
