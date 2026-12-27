/**
 * Grafiğin verisi: sunucunun verdiği tanımı tek biçime getirir, bu veriye uyan türleri seçer, sığmayanı toplar.
 * Tarayıcıya bağlı değildir. Çizim ayarları chart_option.js, çizim motoru chart_engine.js içindedir.
 *
 * Veri biçimleri: single (bir seri), multi (aynı eksende birkaç seri), points (x/y), boxes (beş sayı özeti).
 */
import { __ } from '../lib/i18n.js'
import { columnKind, isEmptyCell, parseNumber } from './cell_value.js'
import { dateText, decimalSign, leadingDate, numberLocale } from './format.js'

const SINGLE = ['single']
const MULTI = ['multi']
const SERIES = ['single', 'multi']

/**
 * Tür kataloğu. `needs`: ordered (zaman gibi sıralı eksen), days (gün gün etiket), whole (bir bütünün parçaları:
 * toplanabilir ve eksi olmayan değerler), target (hedefi olan kalemler), max (tek değer ve üst sınır).
 * `menu: false` türü yalnızca tanımda açıkça istenince çizilir.
 */
export const CHART_TYPES = {
  'column': { label: __('Dikey çubuk'), icon: 'chart-bar', kinds: SERIES },
  'bar': { label: __('Yatay çubuk'), icon: 'chart-bar-horizontal', kinds: SERIES },
  'stacked': { label: __('Yığılmış çubuk'), icon: 'chart-stacked', kinds: MULTI, needs: ['whole'] },
  'stacked-bar': { label: __('Yığılmış yatay çubuk'), icon: 'chart-stacked', kinds: MULTI, needs: ['whole'] },
  'percent': { label: __('Yüzde dağılımı'), icon: 'chart-percent', kinds: MULTI, needs: ['whole'] },
  'line': { label: __('Çizgi'), icon: 'chart-line', kinds: SERIES, needs: ['ordered'] },
  'area': { label: __('Alan'), icon: 'chart-area', kinds: SINGLE, needs: ['ordered'] },
  'stacked-area': { label: __('Yığılmış alan'), icon: 'chart-area', kinds: MULTI, needs: ['ordered', 'whole'] },
  'step': { label: __('Basamak'), icon: 'chart-step', kinds: SERIES, needs: ['ordered'] },
  'cumulative': { label: __('Birikimli'), icon: 'trending-up', kinds: SERIES, needs: ['ordered', 'additive'] },
  'waterfall': { label: __('Şelale'), icon: 'chart-waterfall', kinds: SINGLE, needs: ['additive'] },
  'donut': { label: __('Halka'), icon: 'chart-pie', kinds: SINGLE, needs: ['whole'] },
  'pie': { label: __('Pasta'), icon: 'chart-pie', kinds: SINGLE, needs: ['whole'] },
  'rose': { label: __('Gül'), icon: 'chart-sunburst', kinds: SINGLE, needs: ['whole'] },
  'treemap': { label: __('Ağaç haritası'), icon: 'chart-treemap', kinds: SINGLE, needs: ['whole'] },
  'sunburst': { label: __('Güneş'), icon: 'chart-sunburst', kinds: MULTI, needs: ['whole'] },
  'sankey': { label: __('Akış'), icon: 'chart-flow', kinds: MULTI, needs: ['whole'] },
  'funnel': { label: __('Huni'), icon: 'chart-funnel', kinds: SINGLE, needs: ['whole'] },
  'pareto': { label: __('Pareto'), icon: 'chart-percent', kinds: SINGLE, needs: ['whole', 'unordered'] },
  'radar': { label: __('Radar'), icon: 'chart-radar', kinds: SERIES, needs: ['whole', 'round'] },
  'heatmap': { label: __('Isı haritası'), icon: 'chart-grid', kinds: MULTI, needs: ['positive'] },
  'calendar': { label: __('Takvim haritası'), icon: 'calendar', kinds: SINGLE, needs: ['days', 'positive'] },
  'bullet': { label: __('Hedefe göre'), icon: 'target-arrow', kinds: SINGLE, needs: ['target'] },
  'gauge': { label: __('Gösterge'), icon: 'gauge', kinds: SINGLE, needs: ['max'] },
  'histogram': { label: __('Histogram'), icon: 'chart-histogram', kinds: SINGLE, menu: false },
  'scatter': { label: __('Dağılım'), icon: 'chart-dots', kinds: ['points'] },
  'boxplot': { label: __('Kutu grafiği'), icon: 'chart-box', kinds: ['boxes'] },
}

/** Aynı anda ayırt edilebilen renk sayısı; fazlası "Diğer" serisine iner. */
export const MAX_SERIES = 8
const ROUND = ['donut', 'pie', 'rose']
const PERIOD = /^(\d{2}[./]\d{4}|\d{4}|\d{2}[./]\d{2}([./]\d{4})?|\d{4}-\d{2}(-\d{2})?|\d{4}-(Ç|H)\d{1,2})$/

const number = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const sum = (list) => list.reduce((total, v) => total + v, 0)
/** "31.12.2026" → "2026-12-31"; gün değilse boş metin */
const isoDay = (label) => (label.length === 10 ? leadingDate(label) : '')

/** Tek serinin kalemlerini ya da `labels` + `series` tanımını ortak biçime getirir. */
export function chartModel(spec) {
  const base = {
    title: spec.title || '',
    unit: spec.unit || '',
    digits: Number.isInteger(spec.digits) ? spec.digits : undefined,
    limit: number(spec.limit) || 12,
    additive: spec.additive !== false,
    target: spec.target === undefined || spec.target === null || spec.target === '' ? undefined : number(spec.target),
    targetLabel: spec.targetLabel || __('Hedef'),
    max: number(spec.max) || undefined,
    axes: spec.axes || {},
  }
  if (spec.points)
    return { ...base, kind: 'points', ordered: false, labels: [], series: [], points: spec.points.map((p) => ({ ...p, x: number(p.x), y: number(p.y) })) }
  if (spec.boxes)
    return { ...base, kind: 'boxes', ordered: false, labels: spec.boxes.map((b) => String(b.label)), series: [], boxes: spec.boxes.map((b) => ({ ...b, values: b.values.map(number) })) }
  const items = spec.items || []
  const labels = (spec.series ? spec.labels || [] : items.map((x) => x.label)).map((x) => String(x ?? ''))
  const series = spec.series
    ? spec.series.map((s) => ({ name: String(s.name), values: labels.map((_, i) => number(s.values[i])), texts: s.texts || [], hrefs: s.hrefs || [] }))
    : [{ name: spec.name || spec.title || '', values: items.map((x) => number(x.value)), texts: items.map((x) => x.text), hrefs: items.map((x) => x.href || ''), targets: items.map((x) => (x.target === undefined ? undefined : number(x.target))) }]
  const ordered = spec.ordered ?? (labels.length > 0 && labels.every((x) => PERIOD.test(x)))
  return foldSeries({ ...base, kind: series.length > 1 ? 'multi' : 'single', ordered, labels, series })
}

function foldSeries(model) {
  if (model.series.length <= MAX_SERIES) return model
  if (!model.additive) return { ...model, series: model.series.slice(0, MAX_SERIES), hidden: model.series.length - MAX_SERIES }
  const ranked = model.series.toSorted((a, b) => sum(b.values) - sum(a.values))
  const rest = ranked.slice(MAX_SERIES - 1)
  const kept = new Set(ranked.slice(0, MAX_SERIES - 1))
  const other = { name: __('Diğer ({count})', { count: rest.length }), values: model.labels.map((_, i) => sum(rest.map((s) => s.values[i]))), texts: [], hrefs: [], other: true }
  return { ...model, series: [...model.series.filter((s) => kept.has(s)), other] }
}

function meets(model, need) {
  const all = model.series.flatMap((s) => s.values)
  switch (need) {
    case 'ordered':
      return model.ordered && model.labels.length > 1
    case 'unordered':
      return !model.ordered
    case 'additive':
      return model.additive
    case 'positive':
      return all.every((v) => v >= 0)
    case 'whole':
      return model.additive && all.every((v) => v >= 0) && all.some((v) => v > 0)
    case 'round':
      return model.labels.length >= 3 && model.labels.length <= 10
    case 'days':
      return model.labels.length > 0 && model.labels.every((x) => isoDay(x))
    case 'target':
      return model.series[0]?.targets?.some((t) => t !== undefined) ?? false
    case 'max':
      return model.labels.length === 1 && (model.max ?? model.target ?? 0) > 0
    default:
      return false
  }
}
export const fits = (model, type) => {
  const t = CHART_TYPES[type]
  return Boolean(t) && t.kinds.includes(model.kind) && (t.needs || []).every((need) => meets(model, need))
}
/** Bu veriyle çizilebilen türler, menüdeki sırayla */
export const typesFor = (model) => Object.keys(CHART_TYPES).filter((type) => CHART_TYPES[type].menu !== false && fits(model, type))
/** İstenen tür veriye uymuyorsa uyan ilk tür */
export const chooseType = (model, wanted) => {
  if (fits(model, wanted)) return wanted
  // Tek noktalı çizgi ve toplanamayan yığın çubuğa döner.
  if (model.kind === 'multi' || model.kind === 'single') return model.ordered || wanted === 'column' || wanted === 'histogram' ? 'column' : 'bar'
  return typesFor(model)[0]
}

/**
 * Çizilecek kalemler. Sıralı eksende son dönemler, öbürlerinde en büyükler görünür; kalan toplanabiliyorsa "Diğer" olur.
 * Yakınlaştırılabilen sıralı türlerde veri kesilmez.
 */
export function visibleItems(model, type) {
  if (model.kind === 'multi') return visibleLabels(model)
  if (model.kind !== 'single') return model
  const [s] = model.series
  const keep = (indexes, extra) => ({
    ...model,
    labels: [...indexes.map((i) => model.labels[i]), ...(extra ? [extra.label] : [])],
    series: [
      {
        ...s,
        values: [...indexes.map((i) => s.values[i]), ...(extra ? [extra.value] : [])],
        texts: indexes.map((i) => s.texts[i]),
        hrefs: indexes.map((i) => s.hrefs[i] || ''),
        targets: s.targets ? indexes.map((i) => s.targets[i]) : undefined,
      },
    ],
  })
  const every = model.labels.map((_, i) => i)
  const usable = ROUND.includes(type) || type === 'funnel' || type === 'treemap' ? every.filter((i) => s.values[i] > 0) : every
  if (model.ordered && !ROUND.includes(type)) return usable.length === every.length ? model : keep(usable)
  const limit = ROUND.includes(type) ? Math.min(6, model.limit) : type === 'treemap' ? Math.max(24, model.limit) : model.limit
  const ranked = type === 'funnel' || type === 'pareto' || type === 'treemap' || usable.length > limit ? usable.toSorted((a, b) => s.values[b] - s.values[a]) : usable
  if (ranked.length <= limit) return keep(ranked)
  if (!model.additive) return { ...keep(ranked.slice(0, limit)), hidden: ranked.length - limit }
  const rest = ranked.slice(limit - 1)
  return keep(ranked.slice(0, limit - 1), { label: __('Diğer ({count})', { count: rest.length }), value: sum(rest.map((i) => s.values[i])) })
}

/** Çok serili grafikte sığmayan gruplar */
function visibleLabels(model) {
  if (model.ordered || model.labels.length <= model.limit) return model
  const sums = model.labels.map((_, i) => sum(model.series.map((s) => s.values[i])))
  const ranked = model.labels.map((_, i) => i).toSorted((a, b) => sums[b] - sums[a])
  const [top, rest] = [ranked.slice(0, model.limit - 1), ranked.slice(model.limit - 1)]
  const pickFrom = (list) => top.map((i) => list[i])
  return {
    ...model,
    labels: [...pickFrom(model.labels), ...(model.additive ? [__('Diğer ({count})', { count: rest.length })] : [])],
    series: model.series.map((s) => ({ ...s, values: [...pickFrom(s.values), ...(model.additive ? [sum(rest.map((i) => s.values[i]))] : [])], texts: pickFrom(s.texts), hrefs: pickFrom(s.hrefs).map((x) => x || '') })),
  }
}

const CODE = /^[A-ZÇĞİÖŞÜ]{1,5}-\d+ · (?=\S)/
/** "CR-000004 · Kuzey Lojistik" → "Kuzey Lojistik": eksende kayıt kodu adın yerini yemesin. İki ad aynı kalacaksa dokunulmaz. */
export function shortNames(model) {
  const strip = (names) => {
    const bare = names.map((x) => x.replace(CODE, ''))
    return new Set(bare).size === new Set(names).size ? bare : names
  }
  const names = strip(model.series.map((s) => s.name))
  return { ...model, labels: strip(model.labels), series: model.series.map((s, i) => ({ ...s, name: names[i] })) }
}

/** En küçük kareler doğrusu; ikiden az nokta için boş */
export function trendLine(values) {
  const n = values.length
  if (n < 2) return []
  const mx = (n - 1) / 2
  const my = sum(values) / n
  const slope = sum(values.map((v, i) => (i - mx) * (v - my))) / sum(values.map((_, i) => (i - mx) ** 2))
  return values.map((_, i) => my + slope * (i - mx))
}
export const running = (values) => {
  let total = 0
  return values.map((v) => (total += v))
}
export const average = (values) => (values.length ? sum(values) / values.length : 0)

/** Grafiğin altındaki özet satırı */
export function chartStats(model, type = '') {
  // Dağılımda çubuklar aralıktır; aralıkların ortalaması bir şey anlatmaz.
  if (type === 'histogram' || model.kind !== 'single' || model.labels.length < 2) return []
  const [s] = model.series
  const at = (value) => model.labels[s.values.indexOf(value)]
  const [low, high] = [Math.min(...s.values), Math.max(...s.values)]
  return [
    ...(model.additive ? [{ label: __('Toplam'), value: sum(s.values) }] : []),
    { label: __('Ortalama'), value: average(s.values) },
    { label: __('En yüksek'), value: high, at: at(high) },
    { label: __('En düşük'), value: low, at: at(low) },
  ]
}

const plain = new Map()
/** 1234.5 → "1.234,50 TRY" */
export function formatValue(value, model) {
  const digits = model.digits ?? 0
  const key = `${numberLocale()}:${digits}`
  if (!plain.has(key)) plain.set(key, new Intl.NumberFormat(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 2) }))
  const text = plain.get(key).format(value)
  return model.unit === '%' ? `%${text}` : model.unit ? `${text} ${model.unit}` : text
}
const short = (value) => value.toLocaleString(numberLocale(), { notation: 'compact', maximumFractionDigits: 1 })
/** Eksende yer kazanmak için: 48.200 → "48,2 B" */
export const shortValue = (value, model) => (model.unit === '%' ? `%${short(value)}` : short(value))
/** Sunucunun yazdığı metin varsa o, yoksa biçimlenmiş değer */
export const textAt = (model, s, i) => s.texts[i] ?? formatValue(s.values[i], model)

/** Tablo görünümü ve CSV */
export function chartTable(model) {
  if (model.kind === 'points')
    return {
      heads: [__('Kayıt'), model.axes.x || 'X', model.axes.y || 'Y'],
      rows: model.points.map((p) => [p.label || '', formatValue(p.x, model), formatValue(p.y, model)]),
    }
  if (model.kind === 'boxes')
    return { heads: [__('Grup'), __('En düşük'), __('Alt çeyrek'), __('Ortanca'), __('Üst çeyrek'), __('En yüksek')], rows: model.boxes.map((b) => [b.label, ...b.values.map((v) => formatValue(v, model))]) }
  const single = model.kind === 'single'
  const rows = model.labels.map((label, i) => [label, ...model.series.map((s) => textAt(model, s, i))])
  return { heads: ['', ...model.series.map((s) => (single ? s.name || __('Değer') : s.name))], rows }
}

/* --- Sayfadaki tablodan grafik --- */

const TOTAL_ROW = /^(genel |ara )?toplam\b/i
const clean = (text) => text.replace(/\s+/g, ' ').trim()

/**
 * Tablonun başlıkları ve satırları → sütunlar. Toplam satırı ve birleşik hücreli satırlar sayılmaz; açıkça toplam
 * satırı olan tabloda grafik iki kat değer göstermez.
 */
export function tableColumns(heads, rows, links = []) {
  const kept = rows.map((cells, i) => ({ cells, links: links[i] || [] })).filter(({ cells }) => cells.length === heads.length && !cells.some((c) => TOTAL_ROW.test(clean(c))))
  return heads
    .map((label, i) => ({ label: clean(label), texts: kept.map((r) => clean(r.cells[i])), hrefs: kept.map((r) => r.links[i] || '') }))
    .filter((c) => c.label && c.texts.some((t) => !isEmptyCell(t)))
    .map((c) => ({ ...c, kind: columnKind(c.texts) }))
}
/** Kimlik ve sıra sütunları toplanmaz. */
const COUNTED = /(\bno\b|numara|kod|sıra|vkn|tckn|iban|telefon|yıl\b)/i
export const measureColumns = (columns) => columns.filter((c, i) => c.kind === 'number' && i > 0 && !COUNTED.test(c.label))
/** Her satırda farklı olan sütun (kayıt no, ad) gruplamaya uygun değildir; durum, müşteri, tarih gibi sütunlar uygundur. */
export function groupColumns(columns) {
  const possible = columns.filter((c) => c.kind !== 'number')
  const repeated = possible.filter((c) => new Set(c.texts).size < c.texts.length)
  return repeated.length ? repeated : possible
}

const ISO_MONTH = /^\d{4}-\d{2}$/
/** Aradaki kayıtsız aylar da eksende yer alır. */
function monthsBetween(keys) {
  const out = keys.slice(0, 1)
  while (keys.length && out.at(-1) < keys.at(-1) && out.length < 240) {
    const [y, m] = out.at(-1).split('-').map(Number)
    out.push(m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`)
  }
  return out
}

/** Etiket sütununa göre toplar; ölçü verilmezse satır sayar. Tarih sütunu ay ay gruplanır ve eskiden yeniye dizilir. */
export function tableSpec(columns, { label, values = [] }) {
  const by = columns.find((c) => c.label === label) || columns[0]
  if (!by) return { items: [] }
  const dated = by.kind === 'date'
  const months = dated && new Set(by.texts).size > 31
  const keyOf = (text) => (isEmptyCell(text) ? __('Belirtilmemiş') : dated ? leadingDate(text).slice(0, months ? 7 : 10) : text)
  const isoMonths = !dated && by.texts.every((t) => ISO_MONTH.test(t))
  const groups = Map.groupBy(by.texts.map((text, i) => ({ key: keyOf(text), i })).filter((x) => !dated || leadingDate(by.texts[x.i])), (x) => x.key)
  const keys = dated ? [...groups.keys()].sort() : isoMonths ? monthsBetween([...groups.keys()].sort()) : [...groups.keys()]
  const labelOf = (key) => (isoMonths || dated ? dateText(key) : key)
  const measures = values.map((name) => columns.find((c) => c.label === name && c.kind === 'number')).filter(Boolean)
  const valueOf = (key, m) => (!groups.has(key) ? 0 : m ? sum(groups.get(key).map((x) => parseNumber(m.texts[x.i]) ?? 0)) : groups.get(key).length)
  const digits = measures.some((m) => m.texts.some((t) => t.includes(decimalSign()))) ? 2 : 0
  const shared = { digits, ...(dated || isoMonths ? { ordered: true } : {}) }
  if (measures.length > 1) return { ...shared, labels: keys.map(labelOf), series: measures.map((m) => ({ name: m.label, values: keys.map((k) => valueOf(k, m)) })) }
  // Tek satırlık grup o satırın kaydını açar.
  const hrefOf = (key) => (groups.get(key)?.length === 1 && by.hrefs?.[groups.get(key)[0].i]) || ''
  const items = keys.map((key) => ({ label: labelOf(key), value: valueOf(key, measures[0]), href: hrefOf(key) }))
  return { ...shared, name: measures[0]?.label ?? __('Kayıt sayısı'), items: shared.ordered ? items : items.toSorted((a, b) => b.value - a.value) }
}

export { isoDay }
