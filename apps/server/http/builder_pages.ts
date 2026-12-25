/**
 * YALNIZCA GELİŞTİRME: Module builder'ın sayfa tasarımı (Mimari Kitapçık 14.4). Tuval, üretilen sayfanın kullandığı
 * `buildPage` ve `ui::page/nodes` ile çizilir. Veri tasarlayan kullanıcının izinleriyle sorgu yolundan okunur;
 * kaynağın modülü henüz çalışmıyorsa örnek kayıt gösterilir.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { HttpContext } from '@adonisjs/core/http'
import { FieldSpecError, MAX_DEPTH, pageBlocks, pagePath, pageSources, PlanError, readPageInput, resolvePageInput, STAT_COLORS, type SourceChoice } from '@atlas/cli'
import { AuthorizationError } from '@atlas/kernel'
import { buildPage, defineQuery, type PageField, type PageRow } from '@atlas/sdk'
import { atlasApplication } from './atlas_state.ts'

export interface ModuleLocation {
  readonly root: string
  readonly addons: string
  readonly module: string
}

const LABELS: Readonly<Record<string, string>> = {
  'stat-card': 'Kutucuk',
  'data-table': 'Tablo',
  'chart': 'Grafik',
  'alert': 'Uyarı',
  'badge': 'Etiket',
  'button': 'Düğme',
  'divider': 'Ayraç',
  'empty-state': 'Boş durum',
}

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
    colors: STAT_COLORS,
    maxDepth: MAX_DEPTH,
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
  return ctx.view.render('pages/builder/canvas', { nodes: buildPage(resolved.page, data).nodes, sampled })
}
