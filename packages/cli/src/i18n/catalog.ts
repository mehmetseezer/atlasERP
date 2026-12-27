/**
 * Çeviri kataloglarının bakımı (ADR-0064): kaynak metinleri koddan toplar, katalog dosyalarını onlarla eşitler ve denetler.
 *
 *   atlas i18n:sync     yeni metinleri boş çeviriyle ekler, kullanılmayanları siler
 *   atlas i18n:check    eksik, çelişkili ya da bozuk çevirileri ve çeviriye bağlanmamış metinleri listeler
 *
 * Platformun kullandığı ve en az üç modülün ortak kullandığı metinler `packages/ui/i18n` kataloğunda, modülün kendi
 * metinleri `addons/<modül>/i18n` kataloğunda durur.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { templateMessages } from '@atlas/ui/server'
import { markSource } from './mark.ts'

export const PLATFORM = 'platform'
export const PLATFORM_CATALOG = 'packages/ui/i18n'
/** Tarayıcı kodundaki metinler: `/i18n/<dil>.js` yalnızca bunları gönderir. */
export const BROWSER_TEXTS = `${PLATFORM_CATALOG}/browser.json`
/** Bu kadar modülde geçen metin platform kataloğuna yazılır. */
const SHARED_BY = 3

const PLATFORM_CODE = ['packages/kernel/src', 'packages/sdk/src', 'packages/ui/js', 'apps/server/http', 'apps/server/start', 'apps/server/config']
const PLATFORM_VIEWS = ['packages/ui/views', 'apps/server/resources']
const SKIPPED = new Set(['node_modules', 'tests', 'migrations', 'builder', 'i18n', 'kitchen_sink', 'public', 'dist'])
const LOCALE_FILE = /^([a-z]{2})\.json$/

type Entries = Record<string, string>

export interface Unmarked {
  readonly file: string
  readonly line: number
  readonly text: string
}
export interface Sources {
  /** sahip (platform ya da modül) → kaynak metinler */
  readonly texts: ReadonlyMap<string, ReadonlySet<string>>
  readonly browser: ReadonlySet<string>
  readonly unmarked: readonly Unmarked[]
}

function filesIn(dir: string, extensions: RegExp): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return SKIPPED.has(e.name) ? [] : filesIn(path, extensions)
    return extensions.test(e.name) && !e.name.endsWith('.d.ts') ? [path] : []
  })
}

/** Tur dosyasındaki bütün metinler (`module`, `text`, `title`) */
function tourTexts(path: string): string[] {
  const found: string[] = []
  const visit = (value: unknown, key?: string): void => {
    if (typeof value === 'string') {
      if (key === 'module' || key === 'text' || key === 'title') found.push(value)
    } else if (Array.isArray(value)) for (const v of value) visit(v)
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) visit(v, k)
  }
  visit(JSON.parse(readFileSync(path, 'utf8')))
  return found
}

const modulesIn = (root: string) =>
  existsSync(join(root, 'addons')) ? readdirSync(join(root, 'addons')).filter((m) => existsSync(join(root, 'addons', m, 'module.json'))).sort() : []

/** Modülün gösterilen bütün kaynak metinleri */
export function moduleTexts(root: string, module: string, unmarked: Unmarked[] = []): Set<string> {
  const dir = join(root, 'addons', module)
  const found = new Set<string>()
  const { name } = JSON.parse(readFileSync(join(dir, 'module.json'), 'utf8')) as { name?: string }
  if (name) found.add(name)
  readInto(found, root, [dir], unmarked)
  return found
}

function readInto(found: Set<string>, root: string, dirs: readonly string[], unmarked: Unmarked[], browser?: Set<string>): void {
  for (const path of dirs.flatMap((d) => filesIn(d, /\.(ts|js|edge)$|^(tours|platform|builder)\.json$/))) {
    const file = relative(root, path).split(sep).join('/')
    if (file.endsWith('.json')) {
      for (const text of tourTexts(path)) found.add(text)
      continue
    }
    const source = readFileSync(path, 'utf8')
    if (file.endsWith('.edge')) {
      for (const text of templateMessages(source)) found.add(text)
      continue
    }
    if (/(^|\/)i18n\.(ts|js)$/.test(file)) continue
    const inBrowser = file.startsWith('packages/ui/js/')
    const marked = markSource(source, { path: file, browser: inBrowser })
    for (const text of marked.messages) {
      found.add(text)
      if (inBrowser) browser?.add(text)
    }
    for (const u of marked.unresolved) unmarked.push({ file, ...u })
    if (marked.text !== source) unmarked.push(...firstDifference(file, source, marked.text))
  }
}

function firstDifference(file: string, before: string, after: string): Unmarked[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  // Eklenen import satırı farkın kendisi değildir.
  const known = new Set(b)
  return a.flatMap((text, i) => (known.has(text) || /^import /.test(text) ? [] : [{ file, line: i + 1, text: text.trim() }]))
}

export function collectSources(root: string): Sources {
  const texts = new Map<string, Set<string>>()
  const unmarked: Unmarked[] = []
  const browser = new Set<string>()
  const platform = new Set<string>()
  const core = existsSync(join(root, 'core')) ? readdirSync(join(root, 'core')).filter((c) => c !== 'observability').map((c) => `core/${c}/src`) : []
  readInto(platform, root, [...core, ...PLATFORM_CODE, ...PLATFORM_VIEWS].map((d) => join(root, d)), unmarked, browser)
  texts.set(PLATFORM, platform)
  for (const module of modulesIn(root)) texts.set(module, moduleTexts(root, module, unmarked))
  // Ortak metin tek yerde çevrilir.
  const uses = new Map<string, number>()
  for (const [owner, found] of texts) if (owner !== PLATFORM) for (const t of found) uses.set(t, (uses.get(t) ?? 0) + 1)
  for (const [text, count] of uses) if (count >= SHARED_BY) platform.add(text)
  for (const [owner, found] of texts) if (owner !== PLATFORM) for (const t of [...found]) if (platform.has(t)) found.delete(t)
  return { texts, browser, unmarked }
}

export const catalogDir = (root: string, owner: string) => (owner === PLATFORM ? join(root, PLATFORM_CATALOG) : join(root, 'addons', owner, 'i18n'))

export function readEntries(path: string): Entries {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Entries) : {}
}

const byText = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0)

export const catalogText = (entries: Entries) => `${JSON.stringify(Object.fromEntries(Object.entries(entries).sort(byText)), null, 2)}\n`

/** Projede kataloğu olan diller */
export function catalogLocales(root: string): string[] {
  const dirs = [PLATFORM, ...modulesIn(root)].map((o) => catalogDir(root, o)).filter(existsSync)
  return [...new Set(dirs.flatMap((d) => readdirSync(d).flatMap((f) => LOCALE_FILE.exec(f)?.[1] ?? [])))].sort()
}

export interface SyncResult {
  readonly written: readonly string[]
  readonly missing: number
}

/** Kataloglar kaynak metinlerle aynı anahtarları taşır; sahibi değişen metin çevirisiyle taşınır. */
export function syncCatalogs(root: string, options: { readonly locales?: readonly string[]; readonly write?: boolean } = {}): SyncResult {
  const { texts, browser } = collectSources(root)
  const written: string[] = []
  let missing = 0
  const save = (path: string, content: string) => {
    if (existsSync(path) && readFileSync(path, 'utf8') === content) return
    written.push(relative(root, path).split(sep).join('/'))
    if (options.write === false) return
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  for (const locale of new Set([...catalogLocales(root), ...(options.locales ?? [])])) {
    const known: Entries = {}
    for (const owner of texts.keys())
      for (const [source, target] of Object.entries(readEntries(join(catalogDir(root, owner), `${locale}.json`)))) if (target) known[source] ??= target
    for (const [owner, sources] of texts) {
      const path = join(catalogDir(root, owner), `${locale}.json`)
      const own = readEntries(path)
      const entries: Entries = {}
      for (const source of sources) {
        entries[source] = own[source] || known[source] || ''
        if (!entries[source]) missing++
      }
      save(path, catalogText(entries))
    }
  }
  save(join(root, BROWSER_TEXTS), `${JSON.stringify([...browser].sort(), null, 2)}\n`)
  return { written, missing }
}

export interface CatalogFinding {
  /** Hata çeviriyi yanlış gösterir; uyarı yalnızca eksiktir. */
  readonly severity: 'error' | 'warning'
  readonly file: string
  readonly message: string
}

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

export function checkCatalogs(root: string): CatalogFinding[] {
  const { texts, browser, unmarked } = collectSources(root)
  const found: CatalogFinding[] = unmarked.map((u) => ({ severity: 'warning', file: `${u.file}:${u.line}`, message: `çeviriye bağlanmamış metin: ${u.text.slice(0, 120)}` }))
  for (const locale of catalogLocales(root)) {
    const seen = new Map<string, { target: string; file: string }>()
    for (const [owner, sources] of texts) {
      const path = join(catalogDir(root, owner), `${locale}.json`)
      const file = relative(root, path).split(sep).join('/')
      const entries = readEntries(path)
      for (const source of sources) if (!entries[source]) found.push({ severity: 'warning', file, message: `çevirisi yok: "${source}"` })
      for (const [source, target] of Object.entries(entries)) {
        if (!sources.has(source)) found.push({ severity: 'warning', file, message: `artık kullanılmıyor: "${source}"` })
        if (!target) continue
        const wrong = placeholderError(source, target)
        if (wrong) found.push({ severity: 'error', file, message: `${wrong} ("${source}")` })
        const other = seen.get(source)
        if (other && other.target !== target) found.push({ severity: 'error', file, message: `"${source}" ${other.file} dosyasında başka çevrilmiş: "${other.target}" / "${target}"` })
        seen.set(source, { target, file })
      }
    }
  }
  const listed = existsSync(join(root, BROWSER_TEXTS)) ? new Set(JSON.parse(readFileSync(join(root, BROWSER_TEXTS), 'utf8')) as string[]) : new Set<string>()
  if (catalogLocales(root).length && (listed.size !== browser.size || [...browser].some((t) => !listed.has(t))))
    found.push({ severity: 'warning', file: BROWSER_TEXTS, message: 'tarayıcı metinleri güncel değil (atlas i18n:sync)' })
  return found
}
