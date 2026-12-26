/**
 * YALNIZCA GELİŞTİRME: Module builder'ın sayfa tasarımı (Mimari Kitapçık 14.4). Tuval, üretilen sayfanın kullandığı
 * `buildPage` ve `ui::page/nodes` ile çizilir. Veri tasarlayan kullanıcının izinleriyle sorgu yolundan okunur;
 * kaynağın modülü henüz çalışmıyorsa örnek kayıt gösterilir.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { HttpContext } from '@adonisjs/core/http'
import { FieldSpecError, joinedSources, MAX_DEPTH, PAGE_STYLES, pageBlocks, pagePath, pageSources, PlanError, PROGRESS_COLORS, readPageInput, resolvePageInput, STAT_COLORS, type PageInput, type SourceChoice } from '@atlas/cli'
import { AuthorizationError } from '@atlas/kernel'
import { buildPage, CHART_LOOKS, defineQuery, type PageField, type PageRow } from '@atlas/sdk'
import { atlasApplication } from './atlas_state.ts'

export interface ModuleLocation {
  readonly root: string
  readonly addons: string
  readonly module: string
}

const LABELS: Readonly<Record<string, string>> = {
  'heading': 'Başlık',
  'paragraph': 'Metin',
  'text-list': 'Maddeler',
  'image': 'Görsel',
  'tag': 'Künye',
  'spacer': 'Boşluk',
  'shortcuts': 'Kısayollar',
  'progress-bar': 'İlerleme çubuğu',
  'alert': 'Uyarı',
  'badge': 'Etiket',
  'button': 'Düğme',
  'divider': 'Ayraç',
  'empty-state': 'Boş durum',
}

interface PaletteItem {
  readonly id: string
  readonly label: string
  readonly icon: string
  /** Ağaçtaki tür ve başlangıç ayarları; hazır blokta (static) yoktur */
  readonly type?: string
  readonly given?: Readonly<Record<string, unknown>>
  /** Kayıt türü ister */
  readonly data?: boolean
}
const data = (id: string, label: string, icon: string, type: string, given: Readonly<Record<string, unknown>> = {}): PaletteItem => ({ id, label, icon, type, given, data: true })
const chart = (id: string, label: string, icon: string, look: string, given: Readonly<Record<string, unknown>> = {}) => data(id, label, `ti ti-${icon}`, 'chart', { ...(look ? { look } : {}), ...given })
const section = (id: string, label: string, icon: string, given: Readonly<Record<string, unknown>>): PaletteItem => ({ id, label, icon, type: 'section', given })
const tab = (title: string) => ({ type: 'section', title, blocks: [] })
const ready = (...ids: string[]): PaletteItem[] => {
  const blocks = pageBlocks()
  return ids.map((id) => ({ id, label: LABELS[id] ?? blocks[id]!.label, icon: blocks[id]!.icon }))
}
/** Paletin grupları; hazır blokların simgesi ve özellikleri kayıt defterinden gelir. */
const paletteGroups = (): ReadonlyArray<{ readonly title: string; readonly items: readonly PaletteItem[] }> => [
  {
    title: 'Yerleşim',
    items: [
      section('section', 'Bölüm', 'ti ti-layout-grid', { columns: 1 }),
      section('columns-2', 'İki kolon', 'ti ti-layout-list', { columns: 2 }),
      section('columns-3', 'Üç kolon', 'ti ti-columns-3', { columns: 3 }),
      section('card', 'Kart', 'ti ti-app-window', { look: 'card', title: 'Kart' }),
      section('tabs', 'Sekmeler', 'ti ti-layout-navbar', { look: 'tabs', blocks: [tab('Birinci sekme'), tab('İkinci sekme')] }),
      section('accordion', 'Açılır bölüm', 'ti ti-chevron-down', { look: 'accordion', title: 'Ayrıntılar' }),
      ...ready('divider', 'spacer'),
    ],
  },
  {
    title: 'Sayılar',
    items: [
      data('stat-card', 'Kutucuk', 'ti ti-gauge', 'stat-card'),
      data('progress', 'Tamamlanma oranı', 'ti ti-target-arrow', 'progress'),
      chart('chart-gauge', 'Gösterge', 'gauge', 'gauge', { target: 100, size: 'small' }),
    ],
  },
  {
    title: 'Zaman grafikleri',
    items: [
      chart('chart-line', 'Çizgi grafik', 'chart-line', 'line', { limit: '' }),
      chart('chart-area', 'Alan grafiği', 'chart-area', 'area', { limit: '' }),
      chart('chart-stacked-area', 'Yığılmış alan', 'chart-area', 'stacked-area', { limit: '' }),
      chart('chart-step', 'Basamak grafiği', 'chart-step', 'step', { limit: '' }),
      chart('chart-cumulative', 'Birikimli çizgi', 'trending-up', 'cumulative', { limit: '' }),
      chart('chart-calendar', 'Takvim haritası', 'calendar', 'calendar', { limit: '' }),
    ],
  },
  {
    title: 'Karşılaştırma grafikleri',
    items: [
      chart('chart', 'Çubuk grafik', 'chart-bar-horizontal', ''),
      chart('chart-column', 'Dikey çubuk', 'chart-bar', 'column'),
      chart('chart-stacked', 'Yığılmış çubuk', 'chart-stacked', 'stacked'),
      chart('chart-percent', 'Yüzde dağılımı', 'chart-percent', 'percent'),
      chart('chart-heatmap', 'Isı haritası', 'chart-grid', 'heatmap'),
      chart('chart-radar', 'Radar', 'chart-radar', 'radar', { limit: 8 }),
      chart('chart-pareto', 'Pareto', 'chart-percent', 'pareto'),
      chart('chart-waterfall', 'Şelale', 'chart-waterfall', 'waterfall'),
    ],
  },
  {
    title: 'Pay ve akış grafikleri',
    items: [
      chart('chart-donut', 'Halka grafik', 'chart-pie', 'donut', { limit: 6 }),
      chart('chart-pie', 'Pasta grafik', 'chart-pie', 'pie', { limit: 6 }),
      chart('chart-rose', 'Gül grafiği', 'chart-sunburst', 'rose', { limit: 6 }),
      chart('chart-treemap', 'Ağaç haritası', 'chart-treemap', 'treemap', { limit: 24 }),
      chart('chart-sunburst', 'Güneş grafiği', 'chart-sunburst', 'sunburst'),
      chart('chart-sankey', 'Akış grafiği', 'chart-flow', 'sankey'),
      chart('chart-funnel', 'Huni', 'chart-funnel', 'funnel'),
    ],
  },
  {
    title: 'Dağılım grafikleri',
    items: [
      chart('chart-histogram', 'Histogram', 'chart-histogram', 'histogram'),
      chart('chart-boxplot', 'Kutu grafiği', 'chart-box', 'boxplot'),
      chart('chart-scatter', 'Dağılım grafiği', 'chart-dots', 'scatter'),
    ],
  },
  {
    title: 'Kayıtlar',
    items: [
      data('data-table', 'Tablo', 'ti ti-table', 'data-table'),
      data('summary', 'Özet tablo', 'ti ti-sum', 'summary'),
      data('records', 'Kayıt listesi', 'ti ti-list', 'records'),
      data('records-cards', 'Kayıt kartları', 'ti ti-id-badge-2', 'records', { look: 'cards' }),
      data('records-timeline', 'Zaman çizelgesi', 'ti ti-timeline', 'records', { look: 'timeline' }),
      data('board', 'Pano', 'ti ti-layout-kanban', 'board'),
      data('calendar', 'Takvim', 'ti ti-calendar', 'calendar'),
    ],
  },
  { title: 'Süzgeç', items: [data('form-field', 'Süzgeç alanı', 'ti ti-filter', 'form-field')] },
  { title: 'Metin ve görsel', items: ready('heading', 'paragraph', 'text-list', 'image', 'badge', 'tag') },
  { title: 'Eylem', items: ready('button', 'shortcuts') },
  { title: 'Geri bildirim', items: ready('alert', 'progress-bar', 'empty-state') },
]

/** Modülün tasarlanmış sayfaları */
export function pagesOf(l: ModuleLocation) {
  const dir = join(l.root, l.addons, l.module, 'builder/pages')
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => readPageInput(readFileSync(join(dir, f), 'utf8')))
    : []
}

export function readPage(l: ModuleLocation, id: string) {
  const path = join(l.root, l.addons, l.module, pagePath(id))
  return existsSync(path) ? readPageInput(readFileSync(path, 'utf8')) : undefined
}

/**
 * Kaynakların taranması bütün bağımlı modüllerin sözleşmelerini çözümler ve yarım saniyeyi aşar; tuval her değişiklikte
 * çizildiği için sonuç saklanır. Tasarım ekranı açılınca ve builder dosya yazınca yeniden okunur.
 */
const scanned = new Map<string, SourceChoice[]>()
const scanKey = (l: ModuleLocation) => join(l.root, l.addons, l.module)
function scan(l: ModuleLocation): SourceChoice[] {
  const sources = pageSources(l)
  scanned.set(scanKey(l), sources)
  return sources
}
export const forgetSources = () => scanned.clear()

function resolveDrawn(l: ModuleLocation, payload: string) {
  const page = readPageInput(payload)
  const known = scanned.get(scanKey(l))
  try {
    if (known) return resolvePageInput({ ...l, page, sources: known })
  } catch (error) {
    // Kaynak bu arada komut satırından eklenmiş olabilir; aşağıda güncel dosyalarla denetlenir.
    if (!(error instanceof PlanError || error instanceof FieldSpecError)) throw error
  }
  return resolvePageInput({ ...l, page, sources: scan(l) })
}

/** Tasarım ekranının başlangıç durumu */
export function designState(l: ModuleLocation, id: string | undefined) {
  const page = id === undefined ? null : readPage(l, id)
  const sources = scan(l)
  const palette = Object.fromEntries(
    Object.entries(pageBlocks()).map(([type, x]) => [
      type,
      { label: LABELS[type] ?? x.label, icon: x.icon, props: (x.page ?? []).map((name) => ({ name, ...x.props[name] })) },
    ])
  )
  return {
    kind: 'page',
    module: l.module,
    mode: page ? 'update' : 'create',
    page,
    palette,
    groups: paletteGroups(),
    looks: CHART_LOOKS,
    progressColors: PROGRESS_COLORS,
    styles: PAGE_STYLES,
    colors: STAT_COLORS,
    maxDepth: MAX_DEPTH,
    sources: [...joinsOf(page, sources), ...sources].map(({ id: source, label, fields }) => ({ id: source, label, fields })),
  }
}

/** Sayfanın birleşik kaynakları; tablosu artık okunamayan sorgu listede görünmez, kaydederken nedeni bildirilir. */
function joinsOf(page: PageInput | null | undefined, sources: readonly SourceChoice[]) {
  try {
    return joinedSources(page?.joins ?? [], sources)
  } catch (error) {
    if (error instanceof PlanError || error instanceof FieldSpecError) return []
    throw error
  }
}

/** Sorgu tasarımcısının başlangıç durumu */
export function queryState(l: ModuleLocation, id: string | undefined) {
  const page = id === undefined ? null : readPage(l, id)
  return {
    module: l.module,
    mode: page ? 'update' : 'create',
    page,
    looks: CHART_LOOKS,
    sources: scan(l).map(({ id: source, label, fields }) => ({ id: source, label, fields })),
  }
}

/** Türüne uygun üç örnek değer */
function sample(f: PageField, i: number): unknown {
  if (f.kind === 'enum') return Object.keys(f.options ?? {})[i % Math.max(1, Object.keys(f.options ?? {}).length)] ?? ''
  if (f.kind === 'bool') return i % 2 === 0
  if (f.kind === 'number') return String((i + 1) * 125)
  if (f.kind === 'date') return `2026-0${i + 1}-15`
  return f.kind === 'ref' ? String(i) : `${f.label} ${i + 1}`
}
const samples = (s: SourceChoice): PageRow[] =>
  [0, 1, 2].map((i) => ({ ...Object.fromEntries(s.labels.map((name) => [name, `Örnek ${i + 1}`])), ...Object.fromEntries(s.fields.map((f) => [f.name, sample(f, i)])), id: String(i) }))

/** POST: gönderilen ağacı çizer; geçersizse 422 ve nedeni (düz metin). */
export async function drawCanvas(ctx: HttpContext, l: ModuleLocation) {
  let resolved
  try {
    resolved = resolveDrawn(l, String(ctx.request.input('payload') ?? ''))
  } catch (error) {
    if (!(error instanceof PlanError || error instanceof FieldSpecError)) throw error
    return ctx.response.status(422).type('text/plain').send(error.message)
  }
  const app = atlasApplication()
  const bus = app.bus()
  const known = new Set(bus.handlers().map((h) => h.name))
  const sampled: string[] = []
  const load = async (s: SourceChoice): Promise<readonly PageRow[] | null> => {
    if (known.has(s.query))
      try {
        return await bus.ask(defineQuery<Record<string, never>, PageRow[]>(s.query), {})
      } catch (error) {
        if (error instanceof AuthorizationError) return null
        // Tablosu henüz güncellenmemiş modül okunamaz.
        app.logger.warn('sayfa kaynağı okunamadı', { source: s.id, error })
      }
    sampled.push(s.label)
    return samples(s)
  }
  const data = Object.fromEntries(await Promise.all(resolved.sources.map(async (s) => [s.id, await load(s)] as const)))
  return ctx.view.render('pages/builder/canvas', { nodes: buildPage(resolved.page, data).nodes, sampled, css: resolved.css, design: ctx.request.input('view') !== 'plain', scope: `${l.module}.${resolved.input.id}` })
}
