/**
 * Tek modülün çeviri dosyaları (ADR-0064): Modül Oluşturucu'nun planı ve "Çeviriler" ekranı modülün metinlerini, planlanan
 * dosyaları da sayarak buradan okur. Bütün projenin katalogları: catalog.ts.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { templateMessages, uiViewsPath } from '@atlas/ui/server'
import { markOnce } from './mark.ts'
import { phraseBook, suggestion } from './phrases.ts'

export const SKIPPED = new Set(['node_modules', 'tests', 'migrations', 'i18n', 'kitchen_sink', 'public', 'dist'])
export const LOCALE_FILE = /^([a-z]{2})\.json$/

export type Entries = Record<string, string>

export function filesIn(dir: string, extensions: RegExp): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return SKIPPED.has(e.name) ? [] : filesIn(path, extensions)
    return extensions.test(e.name) && !e.name.endsWith('.d.ts') ? [path] : []
  })
}

/** Tur dosyasındaki bütün metinler (`module`, `text`, `title`) */
export function tourTexts(source: string): string[] {
  const found: string[] = []
  const visit = (value: unknown, key?: string): void => {
    if (typeof value === 'string') {
      if (key === 'module' || key === 'text' || key === 'title') found.push(value)
    } else if (Array.isArray(value)) for (const v of value) visit(v)
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) visit(v, k)
  }
  visit(JSON.parse(source))
  return found
}

export const READ = /\.(ts|js|edge)$|^(tours|platform|builder)\.json$/

export function readEntries(path: string): Entries {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Entries) : {}
}

const byText = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0)

export const catalogText = (entries: Entries) => `${JSON.stringify(Object.fromEntries(Object.entries(entries).sort(byText)), null, 2)}\n`

const placeholders = (text: string) => [...text.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]!)

/** Çevirideki yer tutucular kaynaktakilerden olmalıdır; aksi hâlde ekranda `{ad}` yazar. */
export function placeholderError(source: string, target: string): string | undefined {
  const known = new Set(placeholders(source))
  const strange = placeholders(target).filter((p) => !known.has(p))
  if (strange.length) return `kaynakta olmayan yer tutucu: ${strange.map((p) => `{${p}}`).join(', ')}`
  const used = new Set(placeholders(target))
  const lost = [...known].filter((p) => !used.has(p))
  return lost.length ? `çeviride eksik yer tutucu: ${lost.map((p) => `{${p}}`).join(', ')}` : undefined
}

/** Bir modülün planlanan hâli: yazılacak dosyalar diskteki dosyaların yerini alır, `undefined` dosya silinir. */
export type Overlay = ReadonlyMap<string, string | undefined>

const fileTexts = (path: string, source: string): readonly string[] =>
  path.endsWith('.json') ? tourTexts(source) : path.endsWith('.edge') ? templateTexts(source) : markOnce(path, source).messages

const templates = new Map<string, readonly string[]>()
/** Aynı şablon her önizlemede yeniden ayrıştırılmaz. */
function templateTexts(source: string): readonly string[] {
  let texts = templates.get(source)
  if (!texts) {
    if (templates.size > 5000) templates.clear()
    templates.set(source, (texts = templateMessages(source)))
  }
  return texts
}

/** Planlanan modülün kaynak metinleri */
export function plannedTexts(dir: string, overlay: Overlay): Set<string> {
  const read = (path: string) => (overlay.has(path) ? overlay.get(path) : existsSync(path) ? readFileSync(path, 'utf8') : undefined)
  const inside = [...overlay.keys()].filter((p) => p.startsWith(dir + sep) && READ.test(basename(p)) && !relative(dir, p).split(sep).some((part) => SKIPPED.has(part)))
  const found = new Set<string>()
  const { name } = JSON.parse(read(join(dir, 'module.json')) ?? '{}') as { name?: string }
  if (name) found.add(name)
  for (const path of new Set([...filesIn(dir, READ), ...inside])) for (const text of fileTexts(path.split(sep).join('/'), read(path) ?? '')) found.add(text)
  return found
}

const PLATFORM_DIR = join(uiViewsPath, '..', 'i18n')
const localesIn = (dir: string) => (existsSync(dir) ? readdirSync(dir).flatMap((f) => LOCALE_FILE.exec(f)?.[1] ?? []) : [])
/** Uygulamanın kaynak dil dışındaki dilleri */
export const platformLocales = (): string[] => localesIn(PLATFORM_DIR).sort()

export interface ModuleText {
  readonly source: string
  readonly target: string
  /** Çevirisi yoksa cümle kitabından ya da başka modülden bulunan karşılık */
  readonly suggested?: string
}

/**
 * Modülün kendi metinleri ve çevirileri; ortak metinler platform kataloğundadır, listelenmez. Eksik çeviri başka modülün
 * aynı metninden ya da cümle kitabından önerilir. Adın çevirisi değişince ondan türemiş cümleler yeni adla önerilir.
 */
export function moduleTranslations(dir: string, locale: string, overlay: Overlay = new Map()): ModuleText[] {
  const platform = readEntries(join(PLATFORM_DIR, `${locale}.json`))
  const path = join(dir, 'i18n', `${locale}.json`)
  const saved = readEntries(path)
  const own = overlay.get(path) === undefined ? saved : (JSON.parse(overlay.get(path)!) as Entries)
  const others: Entries = {}
  for (const module of existsSync(dirname(dir)) ? readdirSync(dirname(dir)) : [])
    if (module !== basename(dir)) for (const [source, target] of Object.entries(readEntries(join(dirname(dir), module, 'i18n', `${locale}.json`)))) if (target) others[source] ??= target
  const book = phraseBook(locale)
  const known = (entries: Entries) => (text: string) => entries[text] || platform[text] || others[text]
  return [...plannedTexts(dir, overlay)]
    .filter((source) => !Object.hasOwn(platform, source))
    .sort()
    .map((source) => {
      const target = own[source] ?? ''
      const suggested = suggestion(book, source, known(own)) ?? others[source]
      const derived = target !== '' && target === saved[source] && suggested !== target && suggestion(book, source, known(saved)) === target
      return { source, target: derived ? '' : target, ...(suggested && suggested !== target ? { suggested } : {}) }
    })
}

/** Planın değiştirdiği modülün katalog dosyaları: metinler koda göre güncellenir, eksikler önerilerle dolar. */
export function plannedCatalogs(dir: string, overlay: Overlay): Map<string, string> {
  return new Map(
    platformLocales().map((locale) => [
      join(dir, 'i18n', `${locale}.json`),
      catalogText(Object.fromEntries(moduleTranslations(dir, locale, overlay).map((t) => [t.source, t.target || t.suggested || '']))),
    ])
  )
}
