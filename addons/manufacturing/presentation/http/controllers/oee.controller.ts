/** Üretim · Ekipman etkinliği (OEE) raporu. */
import { AuthorizationError, __, translated, numberLocale, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListWorkcenters, RunOee, type OeeInput, type OeeRow } from '../../../contracts/index.ts'

const DAYS = 30
const ID = /^[0-9a-f-]{36}$/i

/** Bilinmeyen değer yok sayılır; dönem verilmezse son 30 gün, bir yılı aşan dönem kısalır. */
function criteria(ctx: HttpRequestContext): OeeInput {
  const text = (name: string, pattern: RegExp) => (typeof ctx.query[name] === 'string' && pattern.test(ctx.query[name]) ? ctx.query[name] : '')
  const back = (date: string, days: number) => new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10)
  const date = (name: string) => {
    const value = text(name, /^\d{4}-\d{2}-\d{2}$/)
    return Number.isNaN(Date.parse(value)) ? '' : value
  }
  const to = date('to') || localDate(new Date())
  const from = date('from') || back(to, DAYS - 1)
  const workcenterId = text('workcenterId', ID)
  const earliest = back(to, 365)
  return { from: from > to ? to : from < earliest ? earliest : from, to, ...(workcenterId ? { workcenterId } : {}) }
}

const percent = (v: string | null) => (v === null ? '' : `%${Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 1 })}`)
const quantity = (v: string) => Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 3 })
/** "135.00" dakika → "2 sa 15 dk" */
const duration = (v: string) => {
  const minutes = Math.round(Number(v))
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  return [h ? `${h.toLocaleString(numberLocale())} sa` : '', m || !h ? `${m} dk` : ''].filter(Boolean).join(' ')
}
/** Yaygın kabul: %85 ve üstü dünya sınıfı, %60 altı düşük */
const tone = (v: string | null) => (v === null ? 'neutral' : Number(v) >= 85 ? 'success' : Number(v) >= 60 ? 'warning' : 'danger')

async function centers(ctx: HttpRequestContext) {
  try {
    return (await ctx.queries.ask(ListWorkcenters, {})).filter((c) => !c.supplierId).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }))
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const input = criteria(ctx)
  const [report, options, canOpen, canExport] = await Promise.all([ctx.queries.ask(RunOee, input), centers(ctx), ctx.can('manufacturing.workcenter.read'), ctx.can('manufacturing.workcenter.export')])
  return respond.view('manufacturing::workcenters/oee', {
    values: { workcenterId: '', ...input },
    centers: options,
    holidaysKnown: report.holidaysKnown,
    canExport,
    rows: report.rows.map((r) => ({
      href: canOpen ? ctx.url('workcenters.show', { id: r.workcenterId }) : '',
      code: r.code,
      name: r.name,
      oee: percent(r.oee) || __('Veri yok'),
      tone: tone(r.oee),
      numbers: [percent(r.availability), percent(r.performance), percent(r.quality), percent(r.utilization), duration(r.plannedMinutes), duration(r.breakdownMinutes), duration(r.maintenanceMinutes), duration(r.standardMinutes), duration(r.actualMinutes), quantity(r.good), quantity(r.scrap)],
    })),
    links: { action: ctx.url('workcenters.oee'), export: `${ctx.url('workcenters.oee-export')}?${new URLSearchParams({ ...input })}` },
  })
}

const COLUMNS: ReadonlyArray<readonly [string, keyof OeeRow]> = translated([
  ['Kod', 'code'], ['İş merkezi', 'name'], ['OEE (%)', 'oee'], ['Kullanılabilirlik (%)', 'availability'], ['Performans (%)', 'performance'], ['Kalite (%)', 'quality'], ['Doluluk (%)', 'utilization'],
  ['Planlı süre (dk)', 'plannedMinutes'], ['Arıza duruşu (dk)', 'breakdownMinutes'], ['Bakım duruşu (dk)', 'maintenanceMinutes'], ['Standart süre (dk)', 'standardMinutes'], ['Çalışılan süre (dk)', 'actualMinutes'],
  ['Operasyon', 'operations'], ['Sağlam', 'good'], ['Fire', 'scrap'],
])

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { rows } = await ctx.queries.ask(RunOee, criteria(ctx))
  const cell = (r: OeeRow, key: keyof OeeRow) => (key === 'code' || key === 'name' ? r[key] : decimalText(String(r[key] ?? '')))
  return {
    kind: 'download',
    filename: `oee-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(COLUMNS.map(([label]) => label), rows.map((r) => COLUMNS.map(([, key]) => cell(r, key)))),
  }
}
