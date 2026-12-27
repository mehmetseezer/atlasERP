/**
 * Builder ile tasarlanan sayfa (Mimari Kitapçık 14.4). Sayfa ağacı ve kaynaklarının tanımı modülün kodundadır;
 * `buildPage` okunan kayıtları gerçek Edge partial'larının girdisine çevirir. Builder tuvali de üretilen sayfa da bu
 * işlevi ve `ui::page/nodes` görünümünü kullanır, ayrı bir önizleme yolu yoktur.
 *
 * Veri yalnızca sorgu yolundan gelir (`readPage`): kullanıcının göremediği kaynak `null` olur ve blokları gösterilmez.
 */
import { AuthorizationError, __, translated, currentLocale, dateText, numberLocale } from '@atlas/kernel'
import { fillPeriods, periodKey, periodLabel, type ChartPeriod } from './charts.ts'
import { localDate, monthGrid, shiftMonth } from './dates.ts'
import { joinRows, MAX_JOINED, ownRows, valueAt, type PageData, type PageJoin, type PageRow } from './page-join.ts'
import { sumDecimals, type ReportValue } from './report.ts'

// --- Tanım --------------------------------------------------------------------------------------

export type PageFieldKind = 'text' | 'number' | 'date' | 'bool' | 'enum' | 'ref'
export interface PageField {
  /** Sorgu sonucundaki alan; iç içe alan noktayla yazılır: source.number */
  readonly name: string
  readonly label: string
  readonly kind: PageFieldKind
  /** number: en az ondalık basamak */
  readonly digits?: number
  /** enum: değer → etiket */
  readonly options?: Readonly<Record<string, string>>
  /** ref: bağlı kaydın kaynağı */
  readonly source?: string
}
export interface PageSource {
  readonly label: string
  /** Liste ekranının adresi; kayıt ekranı altındadır (/servis/visits/:id) */
  readonly href?: string
  /** Kaydı tanıtan alanlar; ref alanlarında görünür */
  readonly labels: readonly string[]
  readonly fields: readonly PageField[]
}

/**
 * in / not-in: değerlerden biri; empty / filled; past / future: bugünden önce, sonra; month: bu ay;
 * within: bugünden başlayarak `values[0]` gün içinde; gte / lte: en az, en çok `values[0]`
 */
export interface PageCondition {
  readonly field: string
  readonly is: 'in' | 'not-in' | 'empty' | 'filled' | 'past' | 'future' | 'month' | 'within' | 'gte' | 'lte'
  readonly values?: readonly string[]
}
interface Placed {
  /** Bölümde kapladığı kolon */
  readonly span?: number
  /** Öğenin CSS ve JS dosyasındaki adı */
  readonly name?: string
  /** Hazır görünüm ayarları: padding → medium */
  readonly style?: Readonly<Record<string, string>>
}
interface Bound extends Placed {
  readonly source: string
  readonly title?: string
  readonly where?: readonly PageCondition[]
}
export interface SectionBlock extends Placed {
  readonly type: 'section'
  readonly title?: string
  readonly columns?: number
  /** card: kutu; accordion: açılıp kapanır; tabs: her blok bir sekmedir, adı bloğun başlığıdır */
  readonly look?: 'card' | 'accordion' | 'tabs'
  /** accordion: sayfa açılırken kapalı */
  readonly closed?: boolean
  readonly blocks: readonly PageBlock[]
}
export interface StatBlock extends Bound {
  readonly type: 'stat-card'
  /** Toplanan alan; verilmezse kayıt sayısı */
  readonly measure?: string
  /** measure ile ne yapılır; verilmezse toplanır */
  readonly calc?: 'avg' | 'min' | 'max'
  readonly icon?: string
  readonly color?: string
}
export interface TableBlock extends Bound {
  readonly type: 'data-table'
  readonly columns: readonly string[]
  /** Alan adı; azalan için başına - konur */
  readonly sort?: string
  readonly limit?: number
}
/** Grafik türü; `needs` builder denetiminde ve panelinde kullanılır. */
export const CHART_LOOKS = translated({
  'bar': { label: 'Yatay çubuk' },
  'column': { label: 'Dikey çubuk' },
  'stacked': { label: 'Yığılmış çubuk', needs: ['split'] },
  'stacked-bar': { label: 'Yığılmış yatay çubuk', needs: ['split'] },
  'percent': { label: 'Yüzde dağılımı', needs: ['split'] },
  'line': { label: 'Çizgi', needs: ['date'] },
  'area': { label: 'Alan', needs: ['date', 'single'] },
  'stacked-area': { label: 'Yığılmış alan', needs: ['date', 'split'] },
  'step': { label: 'Basamak', needs: ['date'] },
  'cumulative': { label: 'Birikimli çizgi', needs: ['date'] },
  'calendar': { label: 'Takvim haritası', needs: ['date', 'single'] },
  'heatmap': { label: 'Isı haritası', needs: ['split'] },
  'donut': { label: 'Halka', needs: ['single'] },
  'pie': { label: 'Pasta', needs: ['single'] },
  'rose': { label: 'Gül', needs: ['single'] },
  'treemap': { label: 'Ağaç haritası', needs: ['single'] },
  'sunburst': { label: 'Güneş', needs: ['split'] },
  'sankey': { label: 'Akış', needs: ['split'] },
  'funnel': { label: 'Huni', needs: ['single'] },
  'pareto': { label: 'Pareto', needs: ['single'] },
  'waterfall': { label: 'Şelale', needs: ['single'] },
  'radar': { label: 'Radar' },
  'histogram': { label: 'Histogram', needs: ['measure', 'single'] },
  'boxplot': { label: 'Kutu grafiği', needs: ['measure', 'single'] },
  'scatter': { label: 'Dağılım', needs: ['measure', 'against', 'single'] },
  'gauge': { label: 'Gösterge', needs: ['target', 'single'] },
} as const satisfies Record<string, { readonly label: string; readonly needs?: ReadonlyArray<'split' | 'single' | 'date' | 'measure' | 'against' | 'target'> }>)
export type ChartLook = keyof typeof CHART_LOOKS
export interface ChartBlock extends Bound {
  readonly type: 'chart'
  /** Tarih alanı `period` ile (varsayılan ay) gruplanır */
  readonly group: string
  /** Verilmezse tarihte dikey, öbürlerinde yatay çubuk; kırılım varsa yığılmış */
  readonly look?: ChartLook
  readonly period?: 'day' | 'week' | 'quarter' | 'year'
  /** İkinci alan: her değeri ayrı bir seridir */
  readonly split?: string
  readonly measure?: string
  /** measure ile ne yapılır; verilmezse toplanır */
  readonly calc?: 'avg' | 'min' | 'max'
  /** Dağılım grafiğinde dikey eksen */
  readonly against?: string
  /** Hedef çizgisi; göstergede üst sınır */
  readonly target?: number
  readonly average?: boolean
  readonly trend?: boolean
  readonly size?: 'small' | 'large'
  readonly limit?: number
}
/** Koşula uyanların bütün kayıtlara oranı; measure verilirse tutarların oranı */
export interface ProgressBlock extends Bound {
  readonly type: 'progress'
  readonly measure?: string
  readonly color?: string
}
/** Kayıtlar satır, kart ya da zaman çizelgesi olarak */
export interface RecordsBlock extends Bound {
  readonly type: 'records'
  readonly look?: 'cards' | 'timeline'
  readonly main: string
  readonly detail?: string
  readonly badge?: string
  readonly date?: string
  readonly sort?: string
  readonly limit?: number
}
/** Seçim alanının her değeri bir sütun; kartlar taşınmaz, kaydı açar */
export interface BoardBlock extends Bound {
  readonly type: 'board'
  readonly group: string
  readonly main: string
  readonly detail?: string
  /** Sütun başlığındaki toplam */
  readonly measure?: string
  /** Sütunda gösterilen kart */
  readonly limit?: number
}
export interface CalendarBlock extends Bound {
  readonly type: 'calendar'
  readonly date: string
  readonly main: string
}
/** Özet tablo: kayıtlar en çok üç alana göre gruplanır, her grup için hesaplar ve sonda genel toplam yazılır */
export interface SummaryBlock extends Bound {
  readonly type: 'summary'
  readonly groups: readonly string[]
  /** Tarih alanlarının dönemi; verilmezse ay */
  readonly period?: 'day' | 'week' | 'quarter' | 'year'
  readonly values: readonly SummaryValue[]
  /** true: ilk hesabın büyükten küçüğe sırası; verilmezse grupların sırası */
  readonly ranked?: boolean
  readonly limit?: number
}
export interface SummaryValue {
  /** Verilmezse kayıt sayısı */
  readonly field?: string
  /** Verilmezse toplanır */
  readonly calc?: 'avg' | 'min' | 'max'
}
/** Sayfa süzgeci: aynı kaynağın bütün bloklarını süzer. */
export interface FilterBlock extends Placed {
  readonly type: 'form-field'
  readonly source: string
  readonly field: string
  readonly label?: string
}
/** Veri okumayan blok: uyarı, düğme, ayraç gibi */
export interface StaticBlock extends Placed {
  readonly type: 'static'
  readonly block: string
  readonly partial: string
  readonly props: Readonly<Record<string, StaticValue>>
}
export type StaticValue = string | number | boolean | ReadonlyArray<{ readonly text: string; readonly href: string }>
export type DataBlock = StatBlock | TableBlock | ChartBlock | ProgressBlock | RecordsBlock | BoardBlock | CalendarBlock | SummaryBlock
export type PageBlock = SectionBlock | DataBlock | FilterBlock | StaticBlock

export interface PageDefinition {
  readonly id: string
  readonly title: string
  /** Üstteki yol: modül adı */
  readonly module: string
  readonly sources: Readonly<Record<string, PageSource>>
  /** Birleşik kaynaklar: `sources` içindeki adı → nasıl kurulduğu */
  readonly joins?: Readonly<Record<string, PageJoin>>
  /** Öğelerin CSS ve JS dosyaları; `scope` kuralların uygulandığı sayfayı ayırır */
  readonly code?: { readonly scope: string; readonly css?: string; readonly js?: string }
  readonly blocks: readonly PageBlock[]
}

// --- Okuma --------------------------------------------------------------------------------------

/** Kaynakları yan yana okur; sözleşme türleri burada genel satıra iner. */
export async function readPage(load: Readonly<Record<string, () => Promise<readonly object[]>>>): Promise<PageData> {
  const read = async ([name, rows]: [string, () => Promise<readonly object[]>]) => {
    try {
      return [name, (await rows()) as readonly PageRow[]] as const
    } catch (error) {
      if (error instanceof AuthorizationError) return [name, null] as const
      throw error
    }
  }
  return Object.fromEntries(await Promise.all(Object.entries(load).map(read)))
}

// --- Görünüm ------------------------------------------------------------------------------------

export interface PageNode {
  /** Ağaçtaki yeri: 0.2.1 */
  readonly path: string
  readonly type: PageBlock['type']
  readonly span: number
  /** Öğenin adı ve görünüm sınıfları */
  readonly name: string
  readonly classes: string
  readonly title: string
  /** Kaynağı görme izni yok */
  readonly denied: boolean
  /** Blok gösterilemiyorsa nedeni */
  readonly problem: string
  readonly partial: string
  readonly props: Readonly<Record<string, unknown>>
  /** section */
  readonly columns: number
  readonly look: string
  readonly closed: boolean
  readonly children: readonly PageNode[]
}
export interface PageView {
  readonly title: string
  readonly module: string
  /** Sayfada süzgeç var: "Uygula" düğmesi gösterilir */
  readonly filtered: boolean
  readonly code: PageDefinition['code'] | null
  readonly nodes: readonly PageNode[]
}

const NO_VALUE = '—'
const CALCS = translated({ avg: 'ortalama', min: 'en düşük', max: 'en yüksek' } as const)
const DAY = 86_400_000
const raw = (v: unknown): string => (v === null || v === undefined ? '' : String(v))
/** Zaman damgası yerel güne iner. */
const day = (v: string): string => (v.length > 10 ? localDate(new Date(v)) : v)
const number = (v: string, digits: number): string =>
  v === '' ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })

const filterName = (b: FilterBlock) => `f_${b.source.replaceAll('.', '-')}_${b.field.replaceAll('.', '-')}`

/** Dağılım grafiğinde çizilen en çok kayıt */
const MAX_POINTS = 2000
/** Sıralı değerlerin yüzdelik noktası (doğrusal ara değer) */
function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  return sorted[low]! + ((sorted[low + 1] ?? sorted[low]!) - sorted[low]!) * (at - low)
}
/** Değerleri yuvarlak genişlikte en çok on iki aralığa böler. */
function binsOf(values: readonly number[], digits: number) {
  if (!values.length) return []
  const [low, high] = values.reduce(([a, z], v) => [Math.min(a, v), Math.max(z, v)], [Infinity, -Infinity])
  const rough = (high - low) / Math.min(10, Math.max(4, Math.ceil(Math.sqrt(values.length)))) || 1
  const power = 10 ** Math.floor(Math.log10(rough))
  const width = Math.max([1, 2, 5, 10].map((x) => x * power).find((x) => x >= rough)!, digits ? 0 : 1)
  const first = Math.floor(low / width)
  const counts = Array.from({ length: Math.floor(high / width) - first + 1 }, () => 0)
  for (const v of values) counts[Math.floor(v / width) - first]!++
  const edge = (i: number) => ((first + i) * width).toLocaleString(numberLocale(), { maximumFractionDigits: 2 })
  return counts.map((value, i) => ({ label: `${edge(i)} – ${edge(i + 1)}`, value }))
}

const walk = (blocks: readonly PageBlock[]): PageBlock[] => blocks.flatMap((b) => (b.type === 'section' ? [b, ...walk(b.blocks)] : [b]))

export function buildPage(page: PageDefinition, read: PageData, query: Readonly<Record<string, unknown>> = {}, now = new Date()): PageView {
  const today = localDate(now)
  const joined = Object.entries(page.joins ?? {}).map(([name, join]) => [name, joinRows(join, read)] as const)
  const data: PageData = { ...read, ...Object.fromEntries(joined.map(([name, rows]) => [name, rows === undefined ? [] : rows])) }
  const oversized = new Set(joined.flatMap(([name, rows]) => (rows === undefined ? [name] : [])))
  const own = (source: string, name: string, rows: readonly PageRow[]) => ownRows(page.joins?.[source], name, rows)
  const field = (source: string, name: string): PageField =>
    page.sources[source]?.fields.find((f) => f.name === name) ?? { name, label: name, kind: 'text' }
  const param = (name: string) => (typeof query[name] === 'string' ? query[name].slice(0, 200) : '')

  const labels = new Map<string, ReadonlyMap<string, string>>()
  const labelsOf = (source: string): ReadonlyMap<string, string> => {
    let known = labels.get(source)
    if (!known) {
      const names = page.sources[source]?.labels ?? []
      known = new Map((data[source] ?? []).map((r) => [raw(r.id), names.map((n) => raw(valueAt(r, n))).filter(Boolean).join(' · ')]))
      labels.set(source, known)
    }
    return known
  }
  const show = (f: PageField, value: string): string => {
    if (!value) return ''
    if (f.kind === 'bool') return value === 'true' ? __('Evet') : __('Hayır')
    if (f.kind === 'enum') return f.options?.[value] ?? value
    if (f.kind === 'ref') return labelsOf(f.source ?? '').get(value) || __('Listede olmayan kayıt')
    if (f.kind === 'date') return dateText(day(value))
    return f.kind === 'number' ? number(value, f.digits ?? 0) : value
  }

  const filters = walk(page.blocks).filter((b): b is FilterBlock => b.type === 'form-field')
  const passes = (source: string, row: PageRow): boolean =>
    filters.every((b) => {
      if (b.source !== source) return true
      const f = field(source, b.field)
      const value = raw(valueAt(row, b.field))
      const name = filterName(b)
      if (f.kind === 'date') {
        const [from, to] = [param(`${name}_from`), param(`${name}_to`)]
        return (!from && !to) || (value !== '' && day(value) >= from && day(value) <= (to || '9999-12-31'))
      }
      const wanted = param(name)
      if (!wanted) return true
      return f.kind === 'text' ? value.toLocaleLowerCase('tr-TR').includes(wanted.toLocaleLowerCase('tr-TR')) : value === wanted
    })
  const meets = (row: PageRow, c: PageCondition): boolean => {
    const value = raw(valueAt(row, c.field))
    if (c.is === 'in') return (c.values ?? []).includes(value)
    if (c.is === 'not-in') return !(c.values ?? []).includes(value)
    if (c.is === 'empty') return value === ''
    if (c.is === 'filled') return value !== ''
    if (value === '') return false
    const wanted = c.values?.[0] ?? ''
    if (c.is === 'gte') return Number(value) >= Number(wanted)
    if (c.is === 'lte') return Number(value) <= Number(wanted)
    if (c.is === 'past') return day(value) < today
    if (c.is === 'future') return day(value) > today
    if (c.is === 'within') return day(value) >= today && Date.parse(day(value)) <= Date.parse(today) + Number(wanted) * DAY
    return day(value).slice(0, 7) === today.slice(0, 7)
  }
  const rowsOf = (b: DataBlock) =>
    (data[b.source] ?? []).filter((row) => passes(b.source, row) && (b.where ?? []).every((c) => meets(row, c)))

  /** Sayı olmayan ya da dört basamaktan ince değer toplanmaz; yanlış toplam yerine çizgi görünür. */
  const measured = (b: Pick<StatBlock, 'source' | 'measure' | 'calc'>, rows: readonly PageRow[]): string => {
    if (!b.measure) return String(rows.length)
    const f = field(b.source, b.measure)
    try {
      const known = own(b.source, f.name, rows).map((r) => valueAt(r, f.name) as ReportValue).filter((v) => raw(v) !== '')
      const total = sumDecimals(known)
      if (!b.calc) return number(total, f.digits ?? 0)
      if (!known.length) return NO_VALUE
      // Ortalama yalnızca gösterilir, kaydedilmez.
      if (b.calc === 'avg') return (Number(total) / known.length).toLocaleString(numberLocale(), { maximumFractionDigits: Math.max(2, f.digits ?? 0) })
      const ordered = known.map(raw).sort((x, y) => Number(x) - Number(y))
      return number((b.calc === 'min' ? ordered[0] : ordered.at(-1))!, f.digits ?? 0)
    } catch (error) {
      if (error instanceof RangeError) return NO_VALUE
      throw error
    }
  }

  const amount = (row: PageRow, name: string): number | undefined => {
    const value = raw(valueAt(row, name))
    const n = Number(value)
    return value === '' || !Number.isFinite(n) ? undefined : n
  }
  const chartOf = (b: ChartBlock, title: string) => {
    const g = field(b.source, b.group)
    const m = b.measure ? field(b.source, b.measure) : undefined
    const s = b.split ? field(b.source, b.split) : undefined
    const dated = g.kind === 'date'
    const period: ChartPeriod = b.look === 'calendar' ? 'day' : (b.period ?? 'month')
    const type = b.look ?? (s ? (dated ? 'stacked' : 'stacked-bar') : dated ? 'column' : 'bar')
    const rows = rowsOf(b)
    const extra = {
      ...(b.target === undefined ? {} : { target: b.target }),
      ...(b.average ? { average: true } : {}),
      ...(b.trend ? { trend: true } : {}),
      ...(b.size ? { size: b.size } : {}),
      ...(b.calc ? { additive: false } : {}),
      digits: b.calc === 'avg' ? Math.max(2, m?.digits ?? 0) : (m?.digits ?? 0),
      name: m?.label ?? page.sources[b.source]?.label ?? '',
    }
    const base = { title, type, limit: b.limit ?? 12, ...extra }
    const keyOf = (f: PageField, row: PageRow) => {
      const value = raw(valueAt(row, f.name))
      return f.kind === 'date' && value ? periodKey(day(value), f === g ? period : 'month') : value
    }
    const labelOf = (f: PageField, key: string) => (f.kind === 'date' && key ? periodLabel(key, f === g ? period : 'month') : show(f, key) || __('Belirtilmemiş'))
    /** Çizilecek sayı; ortalama ve uç değerler yalnızca gösterilir. */
    const valueOf = (list: readonly PageRow[]): number => {
      if (!m) return list.length
      const known = own(b.source, m.name, list).map((r) => valueAt(r, m.name) as ReportValue).filter((v) => raw(v) !== '')
      if (!b.calc) return Number(sumDecimals(known))
      if (!known.length) return 0
      if (b.calc === 'avg') return Number(sumDecimals(known)) / known.length
      return Math[b.calc](...known.map(Number))
    }
    try {
      if (type === 'gauge') return { ...base, items: [{ label: title, value: valueOf(rows) }] }
      if (type === 'scatter') {
        const [x, y] = [m!, field(b.source, b.against ?? '')]
        const points = rows.flatMap((row) => {
          const [px, py] = [amount(row, x.name), amount(row, y.name)]
          const label = labelsOf(b.source).get(raw(row.id)) || __('Kayıt')
          return px === undefined || py === undefined ? [] : [{ x: px, y: py, label, group: labelOf(g, keyOf(g, row)), href: linkOf(b.source, row) }]
        })
        return { ...base, points: points.slice(0, MAX_POINTS), axes: { x: x.label, y: y.label } }
      }
      if (type === 'histogram') return { ...base, digits: 0, name: page.sources[b.source]?.label ?? '', items: binsOf(own(b.source, m!.name, rows).flatMap((row) => amount(row, m!.name) ?? []), m!.digits ?? 0) }
      const groups = Map.groupBy(rows, (row) => keyOf(g, row))
      // Tarihi olmayan kayıt zaman ekseninde gösterilemez; ortalamada kayıtsız dönem sıfır sayılmaz.
      const known = [...groups.keys()].filter((key) => !dated || key)
      const periods = dated ? (b.calc ? known.sort() : fillPeriods(known, period)) : known
      // Takvim bütün günleri gösterir.
      const keys = dated && b.limit && type !== 'calendar' ? periods.slice(-b.limit) : periods
      if (type === 'boxplot') {
        const boxes = keys.flatMap((key) => {
          const values = own(b.source, m!.name, groups.get(key) ?? []).flatMap((row) => amount(row, m!.name) ?? []).sort((x, y) => x - y)
          return values.length ? [{ label: labelOf(g, key), values: [0, 0.25, 0.5, 0.75, 1].map((q) => quantile(values, q)), count: values.length }] : []
        })
        return { ...base, boxes: dated ? boxes : boxes.sort((x, y) => y.count - x.count).slice(0, b.limit ?? 12) }
      }
      if (s) {
        const splits = [...new Set(rows.map((row) => keyOf(s, row)))]
        const parts = new Map(keys.map((key) => [key, Map.groupBy(groups.get(key) ?? [], (row) => keyOf(s, row))]))
        // Seçim alanının sırası korunur; renk süzgeçle değişmez.
        const order = s.kind === 'enum' ? Object.keys(s.options ?? {}) : []
        const place = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length)
        splits.sort((x, y) => place(x) - place(y) || labelOf(s, x).localeCompare(labelOf(s, y), 'tr'))
        return {
          ...base,
          labels: keys.map((key) => labelOf(g, key)),
          series: splits.map((x) => ({ name: labelOf(s, x), values: keys.map((key) => valueOf(parts.get(key)!.get(x) ?? [])) })),
        }
      }
      const items = keys.map((key) => {
        const value = valueOf(groups.get(key) ?? [])
        return { key, label: labelOf(g, key), value, ...(b.calc ? {} : { text: number(String(value), m?.digits ?? 0) }) }
      })
      const steps = type === 'funnel' && g.kind === 'enum' ? Object.keys(g.options ?? {}) : []
      if (steps.length) items.sort((x, y) => steps.indexOf(x.key) - steps.indexOf(y.key))
      else if (!dated) items.sort((x, y) => y.value - x.value || x.label.localeCompare(y.label, 'tr'))
      return { ...base, items }
    } catch (error) {
      if (error instanceof RangeError) return { title, type, items: [], empty: __('Bu alan toplanamıyor.') }
      throw error
    }
  }

  const sorted = (b: TableBlock | RecordsBlock): readonly PageRow[] => {
    const all = rowsOf(b)
    const name = b.sort?.replace(/^-/, '')
    const by = name ? field(b.source, name) : undefined
    const direction = b.sort?.startsWith('-') ? -1 : 1
    const compare = (x: PageRow, y: PageRow) => {
      const [a, z] = [raw(valueAt(x, by!.name)), raw(valueAt(y, by!.name))]
      // Boş değer yönden bağımsız olarak sonda kalır.
      if (!a || !z) return a ? -1 : z ? 1 : 0
      if (by!.kind === 'number') return (Number(a) - Number(z)) * direction
      return (by!.kind === 'date' ? a.localeCompare(z) : show(by!, a).localeCompare(show(by!, z), 'tr')) * direction
    }
    return by ? all.toSorted(compare) : all
  }
  const linkOf = (source: string, row: PageRow): string => {
    const href = page.sources[source]?.href
    return href && raw(row.id) ? `${href}/${encodeURIComponent(raw(row.id))}` : ''
  }
  const text = (source: string, name: string | undefined, row: PageRow): string => (name ? show(field(source, name), raw(valueAt(row, name))) : '')
  const listHref = (b: DataBlock) => page.sources[b.source]?.href ?? ''

  const tableOf = (b: TableBlock, title: string) => {
    const columns = b.columns.map((name) => field(b.source, name))
    const all = sorted(b)
    const limit = b.limit ?? 10
    return {
      title,
      heads: columns.map((f) => ({ label: f.label, num: f.kind === 'number' })),
      rows: all.slice(0, limit).map((row) => ({
        href: linkOf(b.source, row),
        cells: columns.map((f) => show(f, raw(valueAt(row, f.name)))),
      })),
      total: all.length,
      more: all.length > limit ? listHref(b) : '',
    }
  }
  const recordsOf = (b: RecordsBlock, title: string) => {
    const all = sorted(b)
    const limit = b.limit ?? 10
    return {
      title,
      look: b.look ?? 'list',
      items: all.slice(0, limit).map((row) => ({
        href: linkOf(b.source, row),
        main: text(b.source, b.main, row) || __('Adsız kayıt'),
        detail: text(b.source, b.detail, row),
        badge: text(b.source, b.badge, row),
        date: text(b.source, b.date, row),
      })),
      total: all.length,
      more: all.length > limit ? listHref(b) : '',
    }
  }
  const boardOf = (b: BoardBlock, title: string) => {
    const g = field(b.source, b.group)
    const m = b.measure ? field(b.source, b.measure) : undefined
    const all = rowsOf(b)
    const limit = b.limit ?? 10
    return {
      title,
      columns: Object.entries(g.options ?? {}).map(([value, label]) => {
        const rows = all.filter((row) => raw(valueAt(row, g.name)) === value)
        return {
          label,
          count: rows.length,
          total: m ? measured({ source: b.source, measure: m.name }, rows) : '',
          cards: rows.slice(0, limit).map((row) => ({ href: linkOf(b.source, row), main: text(b.source, b.main, row) || __('Adsız kayıt'), detail: text(b.source, b.detail, row) })),
          hidden: Math.max(0, rows.length - limit),
        }
      }),
    }
  }
  const summaryOf = (b: SummaryBlock, title: string) => {
    const by = b.groups.map((name) => field(b.source, name))
    const period = b.period ?? 'month'
    const keyOf = (f: PageField, row: PageRow) => {
      const value = raw(valueAt(row, f.name))
      return f.kind === 'date' && value ? periodKey(day(value), period) : value
    }
    const labelOf = (f: PageField, key: string) => (f.kind === 'date' && key ? periodLabel(key, period) : show(f, key) || __('Belirtilmemiş'))
    const values = b.values.map((v) => {
      const f = v.field ? field(b.source, v.field) : undefined
      const text = (rows: readonly PageRow[]) => measured({ source: b.source, ...(f ? { measure: f.name } : {}), ...(v.calc ? { calc: v.calc } : {}) }, rows)
      return { label: f ? `${f.label}${v.calc ? ` (${CALCS[v.calc]})` : ''}` : __('Kayıt sayısı'), text }
    })
    const all = rowsOf(b)
    const groups = [...Map.groupBy(all, (row) => JSON.stringify(by.map((f) => keyOf(f, row))))].map(([key, rows]) => ({ keys: JSON.parse(key) as string[], rows }))
    // Boş grup sonda kalır; dönem ve sayı değerine, öbürleri etiketine göre dizilir.
    const compare = (x: readonly string[], y: readonly string[]) => {
      for (const [i, f] of by.entries()) {
        const [a, z] = [x[i]!, y[i]!]
        if (a === z) continue
        if (!a || !z) return a ? -1 : 1
        return f.kind === 'date' ? a.localeCompare(z) : f.kind === 'number' ? Number(a) - Number(z) : labelOf(f, a).localeCompare(labelOf(f, z), 'tr')
      }
      return 0
    }
    groups.sort((x, y) => compare(x.keys, y.keys))
    const first = b.values[0]
    if (b.ranked && first) {
      const score = new Map(groups.map((g) => [g, scoreOf(b.source, first, g.rows)]))
      groups.sort((x, y) => score.get(y)! - score.get(x)!)
    }
    const limit = b.limit ?? 100
    return {
      title,
      heads: [...by.map((f) => ({ label: f.label, num: false })), ...values.map((v) => ({ label: v.label, num: true }))],
      rows: groups.slice(0, limit).map((g) => ({ href: '', cells: [...by.map((f, i) => labelOf(f, g.keys[i]!)), ...values.map((v) => v.text(g.rows))] })),
      total: groups.length,
      more: '',
      note: groups.length > limit ? __('{count} gruptan ilk {limit} tanesi gösteriliyor; toplam bütün kayıtlarındır.', { count: groups.length, limit }) : '',
      foot: all.length ? [...by.map((_f, i) => (i ? '' : __('Toplam'))), ...values.map((v) => v.text(all))] : [],
    }
  }
  /** Sıralamada kullanılan sayı; hesaplanamayan grup sonda kalır. */
  const scoreOf = (source: string, v: SummaryValue, rows: readonly PageRow[]): number => {
    if (!v.field) return rows.length
    const known = own(source, v.field, rows).flatMap((row) => amount(row, v.field!) ?? [])
    if (!known.length) return -Infinity
    if (v.calc === 'min' || v.calc === 'max') return known.reduce((x, y) => Math[v.calc as 'min'](x, y))
    const total = known.reduce((x, y) => x + y, 0)
    return v.calc === 'avg' ? total / known.length : total
  }
  /** Ay adresten gelir (`ay=2026-03`); sayfanın süzgeçleri korunur. */
  const calendarOf = (b: CalendarBlock) => {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(param('ay')) ? param('ay') : today.slice(0, 7)
    const days = monthGrid(month)
    const link = (value: string) => {
      const kept = Object.entries(query).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '' && e[0] !== 'ay')
      return `?${new URLSearchParams([...kept, ['ay', value]]).toString()}`
    }
    const items = rowsOf(b).flatMap((row) => {
      const value = raw(valueAt(row, b.date))
      const date = value && day(value)
      return date && date >= days[0]! && date <= days.at(-1)! ? [{ date, title: text(b.source, b.main, row) || __('Adsız kayıt'), href: linkOf(b.source, row) }] : []
    })
    return { month, days, today, items, previous: link(shiftMonth(month, -1)), next: link(shiftMonth(month, 1)), todayHref: link(today.slice(0, 7)) }
  }
  const progressOf = (b: ProgressBlock, title: string) => {
    const { where: _where, ...whole } = b
    const of = (rows: readonly PageRow[]) => (b.measure ? sumDecimals(own(b.source, b.measure, rows).map((r) => valueAt(r, b.measure!) as ReportValue)) : String(rows.length))
    const color = b.color ? { color: b.color } : {}
    try {
      const [part, all] = [Number(of(rowsOf(b))), Number(of(rowsOf(whole)))]
      return { label: title, value: all > 0 ? Math.min(100, Math.max(0, Math.round((part / all) * 100))) : 0, max: 100, showValue: true, thickness: 'large', ...color }
    } catch (error) {
      if (error instanceof RangeError) return { label: __('{title}: bu alan toplanamıyor', { title }), value: 0, max: 100, ...color }
      throw error
    }
  }

  const filterOf = (b: FilterBlock): { partial: string; props: Record<string, unknown> } => {
    const f = field(b.source, b.field)
    const name = filterName(b)
    const label = b.label || f.label
    if (f.kind === 'date')
      return { partial: 'ui::page/period', props: { name, label, from: param(`${name}_from`), to: param(`${name}_to`) } }
    if (f.kind === 'text' || f.kind === 'number')
      return { partial: 'ui::components/input', props: { name, label, value: param(name), size: 'md' } }
    const known = f.kind === 'enum' && f.options ? Object.keys(f.options) : [...new Set((data[b.source] ?? []).map((r) => raw(valueAt(r, f.name))))].filter(Boolean)
    const options = known.map((value) => ({ value, label: show(f, value) }))
    if (f.kind !== 'enum') options.sort((x, y) => x.label.localeCompare(y.label, 'tr'))
    return {
      partial: 'ui::components/select',
      props: { name, label, value: param(name), options: [{ value: '', label: __('Tümü') }, ...options], searchable: options.length > 10 },
    }
  }

  const defaultTitle = (b: DataBlock): string => {
    const source = page.sources[b.source]?.label ?? b.source
    const measure = 'measure' in b && b.measure ? field(b.source, b.measure).label : source
    return b.type === 'chart' ? __('{measure}, {label} bazında', { measure, label: field(b.source, b.group).label.toLocaleLowerCase(currentLocale()) }) : measure
  }
  const content = (b: Exclude<PageBlock, SectionBlock>, title: string): { partial: string; props: Readonly<Record<string, unknown>> } => {
    if (b.type === 'static') return { partial: b.partial, props: b.props }
    if (b.type === 'form-field') return filterOf(b)
    if (b.type === 'data-table') return { partial: 'ui::page/table', props: tableOf(b, title) }
    if (b.type === 'chart') return { partial: 'ui::components/chart', props: chartOf(b, title) }
    if (b.type === 'summary') return { partial: 'ui::page/table', props: summaryOf(b, title) }
    if (b.type === 'records') return { partial: 'ui::page/records', props: recordsOf(b, title) }
    if (b.type === 'board') return { partial: 'ui::page/board', props: boardOf(b, title) }
    if (b.type === 'calendar') return { partial: 'ui::components/calendar', props: calendarOf(b) }
    if (b.type === 'progress') return { partial: 'ui::components/progress_bar', props: progressOf(b, title) }
    const href = page.sources[b.source]?.href
    return {
      partial: 'ui::components/stat_card',
      props: { title, value: measured(b, rowsOf(b)), ...(b.icon ? { icon: b.icon } : {}), ...(b.color ? { color: b.color } : {}), ...(href ? { href } : {}) },
    }
  }
  const nodes = (blocks: readonly PageBlock[], prefix: string): PageNode[] =>
    blocks.map((b, i): PageNode => {
      const path = `${prefix}${i}`
      const classes = Object.entries(b.style ?? {}).map(([k, v]) => `ax-st-${k}-${v}`).join(' ')
      const base = { path, type: b.type, span: b.span ?? 1, name: b.name ?? '', classes, columns: 1, look: '', closed: false, children: [], denied: false, problem: '' }
      if (b.type === 'section')
        return { ...base, title: b.title ?? '', columns: b.look === 'tabs' ? 1 : (b.columns ?? 1), look: b.look ?? '', closed: b.closed ?? false, partial: '', props: {}, children: nodes(b.blocks, `${path}.`) }
      const title = b.type === 'static' ? '' : b.type === 'form-field' ? b.label || field(b.source, b.field).label : b.title || defaultTitle(b)
      if (b.type !== 'static' && data[b.source] === null) return { ...base, title, denied: true, partial: '', props: {} }
      if (b.type !== 'static' && oversized.has(b.source))
        return { ...base, title, problem: __('Birleştirme {MAX_JOINED} satırı aşıyor. Bağlantı alanlarını denetleyin ya da bağlı tabloyu çıkarın.', { MAX_JOINED: MAX_JOINED.toLocaleString(numberLocale()) }), partial: '', props: {} }
      return { ...base, title, ...content(b, title) }
    })
  return { title: page.title, module: page.module, filtered: filters.length > 0, code: page.code ?? null, nodes: nodes(page.blocks, '') }
}
