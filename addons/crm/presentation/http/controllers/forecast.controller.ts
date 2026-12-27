/** Müşteri ilişkileri · Aylık satış tahmini */
import { AuthorizationError, __, translated, dateLocale, numberLocale, decimalText } from '@atlas/kernel'
import { localDate, respond, shiftMonth, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetSalesForecast, ListOpportunityLinkChoices, OpportunityReports, type ForecastCellDto, type ForecastGroup } from '../../../contracts/index.ts'

const PREFIX = 'opportunities'
const GROUPS: ReadonlyArray<{ value: ForecastGroup; label: string }> = translated([
  { value: 'total', label: 'Yalnızca toplam' },
  { value: 'team', label: 'Satış ekibi' },
  { value: 'owner', label: 'Sahip' },
])
const money = (v: string | null) => (v === null ? '–' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const monthText = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' })
/** Hedefin karşılanan yüzdesi; hedef yoksa boş */
const reach = (c: ForecastCellDto) => (c.target !== null && Number(c.target) > 0 ? Math.round((Number(c.forecast) / Number(c.target)) * 100) : null)

function criteria(ctx: HttpRequestContext) {
  const text = (k: string) => (typeof ctx.query[k] === 'string' ? ctx.query[k] : '')
  const from = /^\d{4}-(0[1-9]|1[0-2])$/.test(text('from')) ? text('from') : localDate(new Date()).slice(0, 7)
  const months = [3, 6, 12].includes(Number(text('months'))) ? Number(text('months')) : 6
  const group = GROUPS.find((g) => g.value === text('group'))?.value ?? 'total'
  return { from, months, group }
}

async function load(ctx: HttpRequestContext) {
  const input = criteria(ctx)
  const data = await ctx.queries.ask(GetSalesForecast, input)
  const users =
    input.group === 'owner'
      ? await ctx.queries.ask(ListOpportunityLinkChoices, { source: 'baseUser' }).catch((error: unknown) => {
          if (error instanceof AuthorizationError) return []
          throw error
        })
      : []
  const nameOf = (key: string, label: string | null) =>
    label ?? (key ? (users.find((u) => u.value === key)?.label ?? (key === ctx.userId ? __('Ben') : __('Listede olmayan kullanıcı'))) : input.group === 'team' ? __('Ekipsiz') : __('Sahipsiz'))
  return { input, data, rows: data.rows.map((r) => ({ ...r, name: nameOf(r.key, r.label) })) }
}

const cells = (c: ForecastCellDto) => {
  const percent = reach(c)
  return {
    count: String(c.count),
    pipeline: money(c.pipeline),
    weighted: money(c.weighted),
    won: money(c.won),
    forecast: money(c.forecast),
    target: money(c.target),
    reach: percent === null ? '' : `%${percent}`,
    reached: percent !== null && percent >= 100,
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [{ input, data, rows }, canExport] = await Promise.all([load(ctx), ctx.can('crm.opportunity.export')])
  const { months, total } = data.total
  const targeted = total.target !== null
  const texts = (pick: (c: ForecastCellDto) => string | null) => ({ values: months.map((c) => Number(pick(c) ?? 0)), texts: months.map((c) => money(pick(c))) })
  return respond.view('crm::opportunities/forecast', {
    tabs: [
      { label: __('Fırsatlar'), href: ctx.url(`${PREFIX}.index`) },
      ...OpportunityReports.map((r) => ({ label: r.label, href: ctx.url(`${PREFIX}.report-${r.id}`) })),
      { label: __('Satış tahmini'), href: ctx.url(`${PREFIX}.report-forecast`), active: true },
    ],
    values: { from: input.from, months: String(input.months), group: input.group },
    options: {
      months: [3, 6, 12].map((n) => ({ value: String(n), label: __('{value} ay', { value: n }) })),
      from: Array.from({ length: 25 }, (_, i) => shiftMonth(localDate(new Date()).slice(0, 7), i - 12)).map((m) => ({ value: m, label: monthText(m) })),
      groups: GROUPS,
    },
    targeted,
    chart: {
      title: __('Aylık tahmin (TRY)'),
      type: 'column',
      ordered: true,
      digits: 2,
      limit: 12,
      labels: data.months.map(monthText),
      series: [{ name: __('Kazanılan'), ...texts((c) => c.won) }, { name: __('Ağırlıklı açık fırsat'), ...texts((c) => c.weighted) }, ...(targeted ? [{ name: __('Hedef'), ...texts((c) => c.target) }] : [])],
    },
    monthRows: data.months.map((m, i) => ({ label: monthText(m), ...cells(months[i]!) })),
    total: cells(total),
    groupLabel: input.group === 'total' ? '' : GROUPS.find((g) => g.value === input.group)!.label,
    groupRows: rows.map((r) => ({ label: r.name, ...cells(r.total) })),
    left: data.left,
    links: { action: ctx.url(`${PREFIX}.report-forecast`), export: canExport ? `${ctx.url(`${PREFIX}.report-forecast-export`)}?${new URLSearchParams({ from: input.from, months: String(input.months), group: input.group })}` : '' },
  })
}

/** Ekrandaki ölçütlerle, gruplanan her satır ve ay ayrı satırdadır. */
export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { input, data, rows } = await load(ctx)
  const number = (v: string | null) => decimalText(v ?? '')
  const lines = (name: string, months: readonly ForecastCellDto[]) =>
    months.map((c, i) => [name, data.months[i]!, String(c.count), number(c.pipeline), number(c.weighted), number(c.won), number(c.forecast), number(c.target)])
  return {
    kind: 'download',
    filename: `satis-tahmini-${input.from}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(
      [input.group === 'team' ? __('Satış ekibi') : __('Sahip'), __('Ay'), __('Açık fırsat'), __('Beklenen gelir'), __('Ağırlıklı gelir'), __('Kazanılan'), __('Tahmin'), __('Hedef')],
      input.group === 'total' ? lines(__('Toplam'), data.total.months) : rows.flatMap((r) => lines(r.name, r.months))
    ),
  }
}
