/** Filo · Raporlar: araç gideri, tüketim, yasal takip ve sürücü kullanımı; ekran ve CSV. */
import { dateText, numberLocale, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { FleetReportOptions, RunFleetReport, type FleetReportDto } from '../../../contracts/index.ts'
import { formFailure, str } from '../form-errors.ts'

type Type = FleetReportDto['columns'][number]['type']
const dmy = (iso: string) => dateText(iso)
const FORMAT: Readonly<Record<Type, (v: string) => string>> = {
  text: (v) => v,
  date: dmy,
  int: (v) => Number(v).toLocaleString(numberLocale()),
  decimal: (v) => Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 3 }),
  money: (v) => Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
}
const show = (type: Type, v: string) => (v === '' ? '' : FORMAT[type](v))
const isNumber = (type: Type) => type !== 'text' && type !== 'date'

/** Adresteki ölçütler; dönem verilmezse yılın başından bugüne. */
function criteria(ctx: HttpRequestContext) {
  const today = localDate(new Date())
  const date = (k: string, fallback: string) => (/^\d{4}-\d{2}-\d{2}$/.test(str(ctx.query[k])) ? str(ctx.query[k]) : fallback)
  return { kind: FleetReportOptions.find((o) => o.value === ctx.query.kind)?.value ?? 'cost', from: date('from', `${today.slice(0, 4)}-01-01`), to: date('to', today) }
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const input = criteria(ctx)
  const href = (name: string, kind: string) => `${ctx.url(name)}?${new URLSearchParams({ ...input, kind })}`
  const loaded = await ctx.queries.ask(RunFleetReport, input).then(
    (report) => ({ report, failure: null }),
    (error: unknown) => ({ report: null, failure: formFailure(error) })
  )
  const canOpen = await ctx.can('fleet.vehicle.read')
  const { report } = loaded
  return respond.view(
    'fleet::reports/index',
    {
      failure: loaded.failure,
      title: FleetReportOptions.find((o) => o.value === input.kind)!.label,
      values: input,
      heads: report ? report.columns.map((c) => ({ label: c.label, num: isNumber(c.type) })) : [],
      rows: report ? report.rows.map((r) => ({ href: r.vehicleId && canOpen ? ctx.url('vehicles.show', { id: r.vehicleId }) : '', cells: r.cells.map((v, i) => show(report.columns[i]!.type, v)) })) : [],
      totals: report ? report.totals.map((v, i) => (i === 0 ? v : show(report.columns[i]!.type, v))) : [],
      notes: report?.notes ?? [],
      kinds: FleetReportOptions.map((o) => ({ label: o.label, href: href('reports.index', o.value), active: o.value === input.kind })),
      links: { action: ctx.url('reports.index'), export: report ? href('reports.export', input.kind) : '' },
    },
    loaded.failure ? 422 : undefined
  )
}

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const input = criteria(ctx)
  const report = await ctx.queries.ask(RunFleetReport, input)
  const cell = (v: string, i: number) => (report.columns[i]!.type === 'date' ? dmy(v) : isNumber(report.columns[i]!.type) ? decimalText(v) : v)
  return {
    kind: 'download',
    filename: `filo-${input.kind}-${input.from}-${input.to}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(report.columns.map((c) => c.label), report.rows.map((r) => r.cells.map(cell))),
  }
}
