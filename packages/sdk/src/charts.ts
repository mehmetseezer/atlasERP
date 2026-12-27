/**
 * Grafik verisi (ui::components/chart): dönem anahtarları, iki alana göre kırılım ve liste raporlarının grafikleri.
 * Buradaki sayılar yalnızca çizilir; kaydedilen ve yazılan tutarlar ondalık metinden gelir (report.ts).
 */
import { __, currentLocale } from '@atlas/kernel'
import { shiftMonth } from './dates.ts'
import { summarize, type ReportGroup, type ReportTotals, type ReportValue } from './report.ts'

export interface ChartItem {
  readonly label: string
  readonly value: number
  readonly text?: string
  readonly href?: string
  readonly target?: number
}
export interface ChartSeries {
  readonly name: string
  readonly values: readonly number[]
  readonly hrefs?: readonly string[]
}
/** Tek seri (items) ya da aynı eksende birkaç seri (labels + series) */
export interface ChartData {
  readonly items?: readonly ChartItem[]
  readonly labels?: readonly string[]
  readonly series?: readonly ChartSeries[]
  readonly digits?: number
  readonly unit?: string
}
export interface ChartProps extends ChartData {
  readonly title: string
  readonly type: string
  readonly class?: string
  /** Kullanıcının seçebildiği ölçüler */
  readonly measures?: ReadonlyArray<ChartData & { readonly label: string }>
}

// --- Dönemler ---------------------------------------------------------------------------------

export type ChartPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year'
const DAY = 86_400_000
/** Bundan çok dönem varsa aradaki boş dönemler eklenmez. */
const MAX_FILLED = 1100

/** 2026-03-18 → ait olduğu dönem: gün, haftanın pazartesisi, 2026-03, 2026-1 (çeyrek) ya da 2026 */
export function periodKey(day: string, period: ChartPeriod): string {
  if (!day) return ''
  if (period === 'day') return day
  if (period === 'year') return day.slice(0, 4)
  if (period === 'quarter') return `${day.slice(0, 4)}-${Math.ceil(Number(day.slice(5, 7)) / 3)}`
  if (period === 'month') return day.slice(0, 7)
  const at = Date.parse(day)
  return new Date(at - ((new Date(at).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10)
}
export const periodLabel = (key: string, period: ChartPeriod): string =>
  period === 'quarter' ? key.replace('-', '-Ç') : key.split('-').reverse().join('.')

function nextPeriod(key: string, period: ChartPeriod): string {
  if (period === 'year') return String(Number(key) + 1).padStart(4, '0')
  if (period === 'month') return shiftMonth(key, 1)
  if (period === 'quarter') return key.endsWith('4') ? `${Number(key.slice(0, 4)) + 1}-1` : `${key.slice(0, 5)}${Number(key.slice(5)) + 1}`
  return new Date(Date.parse(key) + (period === 'week' ? 7 : 1) * DAY).toISOString().slice(0, 10)
}
/** İlk ve son dönemin arasındaki kayıtsız dönemler eklenir; çizgi olmayan ayı atlayıp yanıltmaz. */
export function fillPeriods(keys: Iterable<string>, period: ChartPeriod): string[] {
  const sorted = [...new Set(keys)].filter(Boolean).sort()
  const last = sorted.at(-1)
  if (!last) return []
  const out = [sorted[0]!]
  while (out.at(-1)! < last) {
    if (out.length >= MAX_FILLED) return sorted
    out.push(nextPeriod(out.at(-1)!, period))
  }
  return out
}

// --- Kırılım ----------------------------------------------------------------------------------

export interface ReportCell extends ReportTotals {
  readonly key: string
  readonly split: string
}
type Totals<T> = Readonly<Record<string, (row: T) => ReportValue>>

/** Kayıtları iki alana göre birden gruplar. */
export function crossGroups<T>(rows: readonly T[], o: { readonly group: (row: T) => string; readonly split: (row: T) => string; readonly totals: Totals<T> }): ReportCell[] {
  return [...Map.groupBy(rows, o.group)].flatMap(([key, list]) => summarize(list, { group: o.split, totals: o.totals }).groups.map((g) => ({ ...g, key, split: g.key })))
}

/** Raporun grafikleri: gruplama ve kırılım seçilmişse hücreler, gruplama yoksa her gruplama için birer özet */
export interface ReportCuts {
  readonly cells: readonly ReportCell[]
  readonly panels: Readonly<Record<string, readonly ReportGroup[]>>
}
export function reportCuts<T>(
  rows: readonly T[],
  rule: { readonly groups: Readonly<Record<string, (row: T) => string>>; readonly totals: Totals<T> },
  input: { readonly group?: string | undefined; readonly split?: string | undefined }
): ReportCuts {
  const { groups, totals } = rule
  const group = input.group ? groups[input.group] : undefined
  const split = input.split ? groups[input.split] : undefined
  return {
    cells: group && split ? crossGroups(rows, { group, split, totals }) : [],
    panels: group ? {} : Object.fromEntries(Object.entries(groups).map(([name, of]) => [name, summarize(rows, { group: of, totals }).groups])),
  }
}

// --- Liste raporu -----------------------------------------------------------------------------

interface Named {
  readonly name: string
  readonly label: string
}
export interface ReportChartInput {
  readonly report: { readonly filters: readonly Named[]; readonly groups: readonly Named[]; readonly totals: readonly Named[] }
  readonly input: { readonly from?: string; readonly to?: string; readonly group?: string; readonly split?: string }
  readonly data: ReportCuts & { readonly groups: readonly ReportGroup[] }
  /** Toplam adı → ondalık basamak */
  readonly digits: Readonly<Record<string, number>>
  readonly label: (group: string, key: string) => string
  /** Ekrandaki ölçütler ve raporun adresi; tıklanan parça bunlara eklenir */
  readonly query: URLSearchParams
  readonly action: string
}
const MONTH = 'month'
const MAX_PANELS = 6
const lower = (s: string) => s.toLocaleLowerCase(currentLocale())

/**
 * Gruplama yoksa rapor küçük bir pano olur: ay ay gidiş ve her gruplama için veriye uygun bir grafik. Gruplama varsa tek
 * büyük grafik çizilir; kırılım seçilmişse seriler ona göre ayrılır. Tıklanan parça o kayıtların listesini açar.
 */
export function reportCharts(o: ReportChartInput): ChartProps[] {
  const { report, input, data } = o
  const measures = [
    ...report.totals.map((t) => ({ label: t.label, digits: o.digits[t.name] ?? 0, of: (g: ReportTotals) => Number(g.totals[t.name] ?? 0) })),
    { label: __('Kayıt sayısı'), digits: 0, of: (g: ReportTotals) => g.count },
  ]
  type Measure = (typeof measures)[number]
  const filters = new Set(report.filters.map((f) => f.name))
  const drill = (...picked: ReadonlyArray<readonly [string, string]>): string => {
    const q = new URLSearchParams(o.query)
    q.delete('group')
    q.delete('split')
    for (const [name, key] of picked) {
      if (name === MONTH && key) {
        const end = new Date(Date.parse(`${shiftMonth(key, 1)}-01`) - DAY).toISOString().slice(0, 10)
        const start = `${key}-01`
        q.set('from', input.from && input.from > start ? input.from : start)
        q.set('to', input.to && input.to < end ? input.to : end)
      } else if (key && filters.has(name)) q.set(`f_${name}`, key)
      // Süzülemeyen değer için yanlış liste açılmaz.
      else return ''
    }
    return `${o.action}?${q}`
  }
  const keysOf = (name: string, keys: readonly string[]) => (name === MONTH ? fillPeriods(keys, 'month') : [...new Set(keys)])
  const items = (name: string, groups: readonly ReportGroup[], m: Measure): ChartItem[] => {
    const known = new Map(groups.map((g) => [g.key, g]))
    const list = keysOf(name, groups.map((g) => g.key)).map((key) => {
      const g = known.get(key)
      const href = g ? drill([name, key]) : ''
      return { label: o.label(name, key), value: g ? m.of(g) : 0, ...(href ? { href } : {}) }
    })
    return name === MONTH ? list : list.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'tr'))
  }
  const chart = (title: string, type: string, of: (m: Measure) => ChartData, wide: boolean): ChartProps => {
    const all = measures.map((m) => ({ label: m.label, digits: m.digits, ...of(m) }))
    const { label, ...only } = all[0]!
    const size = wide ? { class: 'ax-chart--wide' } : {}
    return all.length > 1 ? { title: __('{title} bazında', { title }), type, measures: all, ...size } : { title: __('{label}, {title} bazında', { label, title: lower(title) }), type, ...only, ...size }
  }
  const labelOf = (name: string) => report.groups.find((g) => g.name === name)?.label ?? name

  if (input.group && input.split && data.cells.length) {
    const [group, split] = [input.group, input.split]
    const cell = new Map(data.cells.map((c) => [`${c.key}\u0000${c.split}`, c]))
    const keys = keysOf(group, data.cells.map((c) => c.key))
    // Renkler gruplama değişince yer değiştirmesin diye seriler ada göre dizilir.
    const splits = keysOf(split, data.cells.map((c) => c.split)).sort((a, b) => (split === MONTH ? a.localeCompare(b) : o.label(split, a).localeCompare(o.label(split, b), 'tr', { numeric: true })))
    const of = (m: Measure): ChartData => ({
      labels: keys.map((key) => o.label(group, key)),
      series: splits.map((s) => ({
        name: o.label(split, s),
        values: keys.map((key) => (cell.has(`${key}\u0000${s}`) ? m.of(cell.get(`${key}\u0000${s}`)!) : 0)),
        hrefs: keys.map((key) => (cell.has(`${key}\u0000${s}`) ? drill([group, key], [split, s]) : '')),
      })),
    })
    return [chart(`${labelOf(group)} ve ${lower(labelOf(split))}`, group === MONTH ? 'stacked' : 'stacked-bar', of, true)]
  }
  if (input.group) {
    const { group } = input
    return data.groups.length ? [chart(labelOf(group), group === MONTH ? 'area' : 'bar', (m) => ({ items: items(group, data.groups, m) }), true)] : []
  }
  const names = report.groups.map((g) => g.name).sort((a, b) => Number(b === MONTH) - Number(a === MONTH))
  const used = new Set<string>()
  // Aynı panoda aynı biçim yinelenmesin: az değerli alanlar halka, sonra dikey çubuk; çok değerliler çubuk, sonra ağaç haritası.
  const typeFor = (name: string, size: number) => {
    const type = name === MONTH ? 'area' : size <= 6 ? (used.has('donut') ? 'column' : 'donut') : used.has('bar') ? 'treemap' : 'bar'
    used.add(type)
    return type
  }
  const panels = names
    .map((name) => ({ name, groups: data.panels[name] ?? [] }))
    // Tek değerli dağılım bir şey söylemez.
    .filter((p) => new Set(p.groups.map((g) => g.key).filter((k) => p.name !== MONTH || k)).size > 1)
    .slice(0, MAX_PANELS)
  // Ay grafiği tam satırdır; geriye tek sayıda grafik kalırsa sonuncusu satırı doldurur.
  const odd = panels.filter((p) => p.name !== MONTH).length % 2 === 1
  return panels.map((p, i) => chart(labelOf(p.name), typeFor(p.name, p.groups.length), (m) => ({ items: items(p.name, p.groups, m) }), p.name === MONTH || (odd && i === panels.length - 1)))
}
