/**
 * Builder ile tasarlanan sayfa (Mimari Kitapçık 14.4). Sayfa ağacı ve kaynaklarının tanımı modülün kodundadır;
 * `buildPage` okunan kayıtları gerçek Edge partial'larının girdisine çevirir. Builder tuvali de üretilen sayfa da bu
 * işlevi ve `ui::page/nodes` görünümünü kullanır, ayrı bir önizleme yolu yoktur.
 *
 * Veri yalnızca sorgu yolundan gelir (`readPage`): kullanıcının göremediği kaynak `null` olur ve blokları gösterilmez.
 */
import { AuthorizationError } from '@atlas/kernel'
import { localDate } from './dates.ts'
import { sumDecimals, summarize, type ReportValue } from './report.ts'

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

/** in / not-in: değerlerden biri; empty / filled; past: bugünden önce; month: bu ay */
export interface PageCondition {
  readonly field: string
  readonly is: 'in' | 'not-in' | 'empty' | 'filled' | 'past' | 'month'
  readonly values?: readonly string[]
}
interface Placed {
  /** Bölümde kapladığı kolon */
  readonly span?: number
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
  readonly blocks: readonly PageBlock[]
}
export interface StatBlock extends Bound {
  readonly type: 'stat-card'
  /** Toplanan alan; verilmezse kayıt sayısı */
  readonly measure?: string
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
export interface ChartBlock extends Bound {
  readonly type: 'chart'
  /** Tarih alanı aya göre gruplanır ve dikey çizilir */
  readonly group: string
  readonly measure?: string
  readonly limit?: number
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
  readonly props: Readonly<Record<string, string | number | boolean>>
}
export type DataBlock = StatBlock | TableBlock | ChartBlock
export type PageBlock = SectionBlock | DataBlock | FilterBlock | StaticBlock

export interface PageDefinition {
  readonly id: string
  readonly title: string
  /** Üstteki yol: modül adı */
  readonly module: string
  readonly sources: Readonly<Record<string, PageSource>>
  readonly blocks: readonly PageBlock[]
}

// --- Okuma --------------------------------------------------------------------------------------

export type PageRow = Readonly<Record<string, unknown>>
/** Kaynak → kayıtlar; görme izni yoksa null */
export type PageData = Readonly<Record<string, readonly PageRow[] | null>>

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
  readonly title: string
  /** Kaynağı görme izni yok */
  readonly denied: boolean
  readonly partial: string
  readonly props: Readonly<Record<string, unknown>>
  /** section */
  readonly columns: number
  readonly children: readonly PageNode[]
}
export interface PageView {
  readonly title: string
  readonly module: string
  /** Sayfada süzgeç var: "Uygula" düğmesi gösterilir */
  readonly filtered: boolean
  readonly nodes: readonly PageNode[]
}

const NO_VALUE = '—'
const valueAt = (row: PageRow, path: string): unknown =>
  path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), row)
const raw = (v: unknown): string => (v === null || v === undefined ? '' : String(v))
/** Zaman damgası yerel güne iner. */
const day = (v: string): string => (v.length > 10 ? localDate(new Date(v)) : v)
const number = (v: string, digits: number): string =>
  v === '' ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: 4 })

const filterName = (b: FilterBlock) => `f_${b.source.replaceAll('.', '-')}_${b.field.replaceAll('.', '-')}`

const walk = (blocks: readonly PageBlock[]): PageBlock[] => blocks.flatMap((b) => (b.type === 'section' ? [b, ...walk(b.blocks)] : [b]))

export function buildPage(page: PageDefinition, data: PageData, query: Readonly<Record<string, unknown>> = {}, now = new Date()): PageView {
  const today = localDate(now)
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
    if (f.kind === 'bool') return value === 'true' ? 'Evet' : 'Hayır'
    if (f.kind === 'enum') return f.options?.[value] ?? value
    if (f.kind === 'ref') return labelsOf(f.source ?? '').get(value) || 'Listede olmayan kayıt'
    if (f.kind === 'date') return day(value).split('-').reverse().join('.')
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
    return c.is === 'past' ? day(value) < today : day(value).slice(0, 7) === today.slice(0, 7)
  }
  const rowsOf = (b: DataBlock) =>
    (data[b.source] ?? []).filter((row) => passes(b.source, row) && (b.where ?? []).every((c) => meets(row, c)))

  /** Sayı olmayan ya da dört basamaktan ince değer toplanmaz; yanlış toplam yerine çizgi görünür. */
  const measured = (b: StatBlock, rows: readonly PageRow[]): string => {
    if (!b.measure) return String(rows.length)
    const f = field(b.source, b.measure)
    try {
      return number(sumDecimals(rows.map((r) => valueAt(r, f.name) as ReportValue)), f.digits ?? 0)
    } catch (error) {
      if (error instanceof RangeError) return NO_VALUE
      throw error
    }
  }

  const chartOf = (b: ChartBlock, title: string) => {
    const g = field(b.source, b.group)
    const m = b.measure ? field(b.source, b.measure) : undefined
    const month = g.kind === 'date'
    const type = month ? 'column' : 'bar'
    const key = (row: PageRow) => {
      const value = raw(valueAt(row, g.name))
      return month && value ? day(value).slice(0, 7) : value
    }
    try {
      const { groups } = summarize(rowsOf(b), { group: key, totals: m ? { m: (r) => valueAt(r, m.name) as ReportValue } : {} })
      const items = groups
        // Tarihi olmayan kayıt zaman ekseninde gösterilemez.
        .filter((x) => !month || x.key)
        .map((x) => {
          const total = m ? x.totals.m! : String(x.count)
          const label = month ? x.key.split('-').reverse().join('.') : show(g, x.key) || 'Belirtilmemiş'
          return { key: x.key, label, value: Number(total), text: number(total, m?.digits ?? 0) }
        })
        .sort((x, y) => (month ? x.key.localeCompare(y.key) : y.value - x.value || x.label.localeCompare(y.label, 'tr')))
      return { title, type, items, limit: b.limit ?? 12 }
    } catch (error) {
      if (error instanceof RangeError) return { title, type, items: [], empty: 'Bu alan toplanamıyor.' }
      throw error
    }
  }

  const tableOf = (b: TableBlock, title: string) => {
    const columns = b.columns.map((name) => field(b.source, name))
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
    const limit = b.limit ?? 10
    const source = page.sources[b.source]
    return {
      title,
      heads: columns.map((f) => ({ label: f.label, num: f.kind === 'number' })),
      rows: (by ? all.toSorted(compare) : all).slice(0, limit).map((row) => ({
        href: source?.href && raw(row.id) ? `${source.href}/${encodeURIComponent(raw(row.id))}` : '',
        cells: columns.map((f) => show(f, raw(valueAt(row, f.name)))),
      })),
      total: all.length,
      more: source?.href && all.length > limit ? source.href : '',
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
      props: { name, label, value: param(name), options: [{ value: '', label: 'Tümü' }, ...options], searchable: options.length > 10 },
    }
  }

  const defaultTitle = (b: DataBlock): string => {
    const source = page.sources[b.source]?.label ?? b.source
    const measure = b.type !== 'data-table' && b.measure ? field(b.source, b.measure).label : source
    return b.type === 'chart' ? `${measure}, ${field(b.source, b.group).label.toLocaleLowerCase('tr-TR')} bazında` : measure
  }
  const content = (b: Exclude<PageBlock, SectionBlock>, title: string): { partial: string; props: Readonly<Record<string, unknown>> } => {
    if (b.type === 'static') return { partial: b.partial, props: b.props }
    if (b.type === 'form-field') return filterOf(b)
    if (b.type === 'data-table') return { partial: 'ui::page/table', props: tableOf(b, title) }
    if (b.type === 'chart') return { partial: 'ui::components/chart', props: chartOf(b, title) }
    const href = page.sources[b.source]?.href
    return {
      partial: 'ui::components/stat_card',
      props: { title, value: measured(b, rowsOf(b)), ...(b.icon ? { icon: b.icon } : {}), ...(b.color ? { color: b.color } : {}), ...(href ? { href } : {}) },
    }
  }
  const nodes = (blocks: readonly PageBlock[], prefix: string): PageNode[] =>
    blocks.map((b, i): PageNode => {
      const path = `${prefix}${i}`
      const base = { path, type: b.type, span: b.span ?? 1, columns: 1, children: [], denied: false }
      if (b.type === 'section')
        return { ...base, title: b.title ?? '', columns: b.columns ?? 1, partial: '', props: {}, children: nodes(b.blocks, `${path}.`) }
      const title = b.type === 'static' ? '' : b.type === 'form-field' ? b.label || field(b.source, b.field).label : b.title || defaultTitle(b)
      if (b.type !== 'static' && data[b.source] === null) return { ...base, title, denied: true, partial: '', props: {} }
      return { ...base, title, ...content(b, title) }
    })
  return { title: page.title, module: page.module, filtered: filters.length > 0, nodes: nodes(page.blocks, '') }
}
