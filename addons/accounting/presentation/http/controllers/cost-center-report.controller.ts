/** Genel muhasebe · Mali tablolar · Masraf merkezi raporu (ekran ve CSV). */
import { __ } from '@atlas/kernel'
import type { HttpRequestContext, HttpResponse } from '@atlas/sdk'
import { GetCostCenterReport, GetReportLookups, type CostCenterReportDto } from '../../../contracts/index.ts'
import { str, trMoney } from '../form-errors.ts'
import { COST_CENTER_TYPE } from '../labels.ts'
import { csv, page, queryText, range } from './reports.controller.ts'

const filterOf = (ctx: HttpRequestContext) => {
  const costCenterId = str(ctx.query.costCenterId)
  return { ...range(ctx), ...(costCenterId ? { costCenterId } : {}) }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const filter = filterOf(ctx)
  const { costCenters } = await ctx.queries.ask(GetReportLookups, {})
  return page<CostCenterReportDto>(
    ctx,
    { view: 'cost-centers', route: 'reports.cost-centers', filter },
    () => ctx.queries.ask(GetCostCenterReport, filter),
    (r) => ({
      total: trMoney(r.total),
      rows: r.rows.map((c) => ({
        code: c.code,
        name: c.name,
        type: COST_CENTER_TYPE[c.type] ?? '',
        indent: 12 + c.depth * 16,
        own: trMoney(c.own),
        total: trMoney(c.total),
        accounts: c.accounts.map((a) => ({
          code: a.code,
          name: a.name,
          amount: trMoney(a.amount),
          // Ekstre alt merkezleri de içerir; tutar yalnızca alt merkezi olmayan satırda birebir tutar.
          href: c.costCenterId
            ? `${ctx.url('reports.statement')}${queryText({ accountCode: a.code, costCenterId: c.costCenterId, from: r.from, to: r.to })}`
            : '',
        })),
      })),
    }),
    { centers: costCenters.map((c) => ({ value: c.id, label: `${c.code} ${c.name}` })) }
  )
}

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const r = await ctx.queries.ask(GetCostCenterReport, filterOf(ctx))
  return csv(
    `masraf-merkezi-${r.from}-${r.to}`,
    [__('Masraf merkezi kodu'), __('Masraf merkezi'), __('Tür'), __('Hesap kodu'), __('Hesap adı'), __('Tutar (TRY)')],
    r.rows.flatMap((c) => c.accounts.map((a) => [c.code, c.name, COST_CENTER_TYPE[c.type] ?? '', a.code, a.name, a.amount]))
  )
}
