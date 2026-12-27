/** Perakende satış · Raporlar: ekran ve CSV. */
import { __, numberLocale, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { PosReportOptions, RunPosReport, type PosReportDto } from '../../../contracts/index.ts'
import { formFailure, str } from '../form-errors.ts'
import { dmy, money } from '../format.ts'
import { posNames } from '../names.ts'

const ID = /^[A-Za-z0-9-]{1,64}$/
type Type = PosReportDto['columns'][number]['type']
const FORMAT: Readonly<Record<Type, (v: string) => string>> = {
  text: (v) => v,
  date: dmy,
  int: (v) => Number(v).toLocaleString(numberLocale()),
  decimal: (v) => Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 3 }),
  money,
  percent: (v) => `%${Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 1 })}`,
}
const show = (type: Type, v: string) => (v === '' ? '' : FORMAT[type](v))
const isNumber = (type: Type) => type !== 'text' && type !== 'date'

/** Adresteki ölçütler; dönem verilmezse ayın başından bugüne. */
function criteria(ctx: HttpRequestContext) {
  const today = localDate(new Date())
  const date = (k: string, fallback: string) => (/^\d{4}-\d{2}-\d{2}$/.test(str(ctx.query[k])) ? str(ctx.query[k]) : fallback)
  return { kind: PosReportOptions.find((o) => o.value === ctx.query.kind)?.value ?? 'registers', from: date('from', `${today.slice(0, 7)}-01`), to: date('to', today), storeId: ID.test(str(ctx.query.storeId)) ? str(ctx.query.storeId) : '' }
}

/** Boş mağaza: hepsi */
const queryOf = ({ storeId, ...rest }: ReturnType<typeof criteria>) => ({ ...rest, ...(storeId ? { storeId } : {}) })

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const input = criteria(ctx)
  const href = (name: string, kind: string) => `${ctx.url(name)}?${new URLSearchParams({ ...input, kind })}`
  const loaded = await ctx.queries.ask(RunPosReport, queryOf(input)).then(
    (report) => ({ report, failure: null }),
    (error: unknown) => ({ report: null, failure: formFailure(error) })
  )
  const [names, canShift, canReceipt] = await Promise.all([posNames(ctx), ctx.can('pos.shift.read'), ctx.can('pos.receipt.read')])
  const linkOf = (link: PosReportDto['rows'][number]['link']) => (link && (link.kind === 'shift' ? canShift : canReceipt) ? ctx.url(`${link.kind}s.show`, { id: link.id }) : '')
  const { report } = loaded
  return respond.view(
    'pos::reports/index',
    {
      failure: loaded.failure,
      title: PosReportOptions.find((o) => o.value === input.kind)!.label,
      values: input,
      stores: [{ value: '', label: __('Hepsi') }, ...names.stores],
      heads: report ? report.columns.map((c) => ({ label: c.label, num: isNumber(c.type) })) : [],
      rows: report ? report.rows.map((r) => ({ href: linkOf(r.link), cells: r.cells.map((v, i) => show(report.columns[i]!.type, v)) })) : [],
      totals: report ? report.totals.map((v, i) => (i === 0 ? v : show(report.columns[i]!.type, v))) : [],
      notes: report?.notes ?? [],
      kinds: PosReportOptions.map((o) => ({ label: o.label, href: href('reports.index', o.value), active: o.value === input.kind })),
      links: { action: ctx.url('reports.index'), export: report ? href('reports.export', input.kind) : '' },
    },
    loaded.failure ? 422 : undefined
  )
}

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const input = criteria(ctx)
  const report = await ctx.queries.ask(RunPosReport, queryOf(input))
  const cell = (v: string, i: number) => (report.columns[i]!.type === 'date' ? dmy(v) : isNumber(report.columns[i]!.type) ? decimalText(v) : v)
  return {
    kind: 'download',
    filename: `perakende-${input.kind}-${input.from}-${input.to}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(report.columns.map((c) => c.label), report.rows.map((r) => r.cells.map(cell))),
  }
}
