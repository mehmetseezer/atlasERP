/** Stok yönetimi · Planlama · İkmal önerileri: kuralların bugünkü durumu ve önerinin satın almaya/üretime gönderilmesi. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListReplenishment, ReorderRuleRouteOptions, RunReplenishment } from '../../../contracts/index.ts'
import { formFailure, list, type FormFailure } from '../form-errors.ts'

const needs = (qty: string) => Number(qty) > 0

async function page(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string } = {}): Promise<HttpResponse> {
  const [rows, canRun] = await Promise.all([ctx.queries.ask(ListReplenishment, {}), ctx.can('stock.order.request')])
  const all = ctx.query.all === '1'
  return respond.view(
    'stock::replenishment/index',
    {
      ...extra,
      canRun,
      count: rows.filter((r) => needs(r.suggested)).length,
      rows: rows
        .filter((r) => all || needs(r.suggested))
        .map((r) => ({
          ...r,
          needed: needs(r.suggested),
          routeLabel: ReorderRuleRouteOptions.find((o) => o.value === r.route)?.label ?? '',
          href: ctx.url('reorder-rules.show', { id: r.ruleId }),
        })),
      filters: [
        { label: __('İhtiyacı olanlar'), href: ctx.url('replenishment.index'), active: !all },
        { label: __('Tüm kurallar'), href: `${ctx.url('replenishment.index')}?all=1`, active: all },
      ],
      links: { run: ctx.url('replenishment.run'), rules: ctx.url('reorder-rules.index') },
    },
    extra.failure ? 422 : 200
  )
}

export function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const sent = Number(ctx.query.sent)
  return page(ctx, Number.isInteger(sent) && ctx.query.sent ? { saved: sent ? __('{sent} öneri gönderildi: satın alma ya da üretim taslağı birazdan açılır.', { sent }) : __('Gönderilecek ihtiyaç yok.') } : {})
}

export async function run(ctx: HttpRequestContext): Promise<HttpResponse> {
  const ruleIds = list(ctx.body.ruleIds)
  if (!ruleIds.length) return page(ctx, { failure: { message: __('En az bir öneri seçin.'), fields: {} } })
  try {
    const r = await ctx.commands.dispatch(RunReplenishment, { ruleIds })
    return respond.redirect(`${ctx.url('replenishment.index')}?sent=${r.suggested}`)
  } catch (error) {
    return page(ctx, { failure: formFailure(error) })
  }
}
