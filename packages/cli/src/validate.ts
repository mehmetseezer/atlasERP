/**
 * atlas module:validate (Mimari Kitapçık 5.7): bir modülün kaynak kodunu uygulamayı başlatmadan
 * denetler. Kontroller yalnızca dosya sistemini okur; sonuç her madde için ayrı raporlanır.
 *
 *  1. manifest    module.json şemaya uyuyor, id klasör adıyla aynı (Core'un doğrulayıcısı).
 *  2. entry       entry dosyası var ve varsayılan export bir defineModule(...) çağrısı.
 *  3. tables      migration'lar yalnızca modülün önekli tablolarına dokunuyor; tablolar manifestte.
 *  4. names       izin, olay, komut ve sorgu adları modül ad alanında; kodda tanımlı izinler manifestte.
 *  5. imports     başka modül yalnızca contracts üzerinden ve manifestte bildirilerek import ediliyor.
 *  6. access      her komut ve sorgu işleyicisi bir izin bildiriyor ya da açıkça public.
 *  7. company     şirket kapsamlı her tabloda company_id NOT NULL ve company_id ile başlayan indeks var.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { validateManifest } from '@atlas/core-runtime/manifest'
import { CORE_VERSION } from '@atlas/core-runtime/version'
import { SDK_VERSION } from '@atlas/sdk'

export type Severity = 'error' | 'warning'

export interface Finding {
  readonly severity: Severity
  readonly message: string
  /** Modül klasörüne göreli dosya yolu. */
  readonly file?: string
}

export interface CheckResult {
  readonly id: 'manifest' | 'entry' | 'tables' | 'names' | 'imports' | 'access' | 'company'
  readonly title: string
  readonly findings: readonly Finding[]
}

export interface ModuleReport {
  readonly module: string
  readonly dir: string
  readonly checks: readonly CheckResult[]
  readonly errors: number
  readonly warnings: number
}

export const CHECK_TITLES: Record<CheckResult['id'], string> = {
  manifest: 'module.json şemaya uyuyor; id klasör adıyla aynı',
  entry: 'entry dosyası var ve varsayılan export bir ModuleDefinition',
  tables: 'tablolar önekli; başka modülün tablosuna dokunan migration yok',
  names: 'izin, olay, komut ve sorgu adları modül ad alanında; çakışma yok',
  imports: 'importlar manifest bağımlılıklarıyla uyumlu',
  access: 'her komut ve sorgu işleyicisi izin bildiriyor veya açıkça public',
  company: 'şirket kapsamlı tablolarda company_id NOT NULL ve indeks var',
}

interface Manifest {
  id?: string
  entry?: string
  dependencies?: { required?: Record<string, string>; optional?: Record<string, string> }
  data?: { tablePrefix?: string; tables?: Array<{ name: string; scope: string }> }
  events?: { publishes?: Array<{ name: string } | string>; subscribes?: string[] }
  permissions?: string[]
}

interface SourceFile {
  /** Modül klasörüne göreli, / ayraçlı. */
  readonly rel: string
  readonly abs: string
  readonly text: string
}

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.turbo'])
const BUILTINS = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)])
/** Modüllerin import edebildiği paylaşılan paketler (Bölüm 2.4, 4.5). */
const ALLOWED_PACKAGES = new Set(['@atlas/sdk', '@atlas/kernel'])

function walk(dir: string, exts: readonly string[], out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name)
    if (statSync(abs).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(abs, exts, out)
    } else if (exts.some((e) => name.endsWith(e)) && !name.endsWith('.d.ts')) out.push(abs)
  }
  return out
}

const toRel = (root: string, abs: string) => relative(root, abs).split(sep).join('/')

/** Yorumları boşlukla değiştirir (satır numaraları ve konumlar korunur); string içeriği korunur. */
function stripComments(code: string): string {
  let out = ''
  let i = 0
  let quote: string | null = null
  while (i < code.length) {
    const ch = code[i]!
    const next = code[i + 1]
    if (quote) {
      out += ch
      if (ch === '\\') {
        out += next ?? ''
        i += 2
        continue
      }
      if (ch === quote) quote = null
      i++
    } else if (ch === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') {
        out += ' '
        i++
      }
    } else if (ch === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2)
      const stop = end < 0 ? code.length : end + 2
      out += code.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
    } else {
      if (ch === "'" || ch === '"' || ch === '`') quote = ch
      out += ch
      i++
    }
  }
  return out
}

/** Bir string literalinin içini boşlukla değiştirir; süslü parantez sayımını şaşırtmasın diye. */
function blankStrings(code: string): string {
  return code.replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => m[0] + ' '.repeat(m.length - 2) + m[0])
}

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length
}

// --- SQL çözümleme ---------------------------------------------------------------------------

interface SqlTable {
  readonly name: string
  readonly file: string
  readonly body: string
}

const IDENT = String.raw`["\`\[]?([A-Za-z_][A-Za-z0-9_]*)["\`\]]?`

function stripSqlComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Migration'ın dokunduğu tablo adları (oluşturma, değiştirme, silme, indeks, veri). */
function sqlTableRefs(sql: string): string[] {
  const refs: string[] = []
  const patterns = [
    new RegExp(String.raw`\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${IDENT}`, 'gi'),
    new RegExp(String.raw`\bALTER\s+TABLE\s+${IDENT}`, 'gi'),
    new RegExp(String.raw`\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?${IDENT}`, 'gi'),
    new RegExp(String.raw`\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?\S+\s+ON\s+${IDENT}`, 'gi'),
    new RegExp(String.raw`\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+${IDENT}`, 'gi'),
    new RegExp(String.raw`\bUPDATE\s+(?:OR\s+\w+\s+)?${IDENT}\s+SET\b`, 'gi'),
    new RegExp(String.raw`\bDELETE\s+FROM\s+${IDENT}`, 'gi'),
    new RegExp(String.raw`\bREFERENCES\s+${IDENT}`, 'gi'),
  ]
  for (const re of patterns) for (const m of sql.matchAll(re)) refs.push(m[1]!)
  return refs
}

function sqlCreatedTables(sql: string, file: string): SqlTable[] {
  const out: SqlTable[] = []
  const re = new RegExp(String.raw`\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${IDENT}\s*\(`, 'gi')
  for (const m of sql.matchAll(re)) {
    let depth = 1
    let i = m.index + m[0].length
    const start = i
    while (i < sql.length && depth > 0) {
      if (sql[i] === '(') depth++
      else if (sql[i] === ')') depth--
      i++
    }
    out.push({ name: m[1]!, file, body: sql.slice(start, i - 1) })
  }
  return out
}

/** Tabloya ait indeks kolon listeleri (CREATE INDEX ... ON t (a, b)). */
function sqlIndexes(sql: string): Array<{ table: string; columns: string[] }> {
  const re = new RegExp(
    String.raw`\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?\S+\s+ON\s+${IDENT}\s*\(([^)]*)\)`,
    'gi'
  )
  return [...sql.matchAll(re)].map((m) => ({
    table: m[1]!,
    columns: m[2]!.split(',').map((c) =>
      c
        .trim()
        .split(/\s+/)[0]!
        .replace(/["`[\]]/g, '')
    ),
  }))
}

// --- Denetim ---------------------------------------------------------------------------------

export interface ValidateOptions {
  readonly root: string
  /** Virgülle ayrılmış addons kökleri (göreli ya da mutlak). Varsayılan: addons */
  readonly addons?: string
}

/** Kökteki bütün modül klasörleri (module.json taşıyanlar). */
export function discoverModules(o: ValidateOptions): Array<{ id: string; dir: string }> {
  const roots = (o.addons ?? 'addons').split(',').map((r) => resolve(o.root, r.trim()))
  const found: Array<{ id: string; dir: string }> = []
  for (const r of roots) {
    if (!existsSync(r)) continue
    for (const name of readdirSync(r).sort()) {
      const dir = join(r, name)
      if (statSync(dir).isDirectory() && existsSync(join(dir, 'module.json'))) found.push({ id: name, dir })
    }
  }
  return found
}

interface Sibling {
  readonly id: string
  readonly dir: string
  readonly packageName?: string
  readonly names: ReadonlySet<string>
}

/** Komut ve sorgu adları: defineCommand/defineQuery('ad'). */
function messageNames(files: readonly SourceFile[]): Array<{ name: string; file: string; line: number }> {
  const out: Array<{ name: string; file: string; line: number }> = []
  for (const f of files) {
    if (!f.rel.startsWith('contracts/')) continue
    const code = stripComments(f.text)
    for (const m of code.matchAll(/\bdefine(?:Command|Query)\s*(?:<[\s\S]*?>)?\s*\(\s*(['"])([^'"]+)\1/g)) {
      out.push({ name: m[2]!, file: f.rel, line: lineOf(code, m.index) })
    }
  }
  return out
}

function readSibling(id: string, dir: string): Sibling {
  const pkgPath = join(dir, 'package.json')
  const packageName = existsSync(pkgPath)
    ? (JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: string }).name
    : undefined
  const files = walk(dir, ['.ts']).map((abs) => ({ rel: toRel(dir, abs), abs, text: readFileSync(abs, 'utf8') }))
  return { id, dir, ...(packageName ? { packageName } : {}), names: new Set(messageNames(files).map((n) => n.name)) }
}

export function validateModule(id: string, o: ValidateOptions): ModuleReport {
  const all = discoverModules(o)
  const self = all.find((m) => m.id === id)
  if (!self) throw new Error(`"${id}" modülü bulunamadı (${o.addons ?? 'addons'} altında module.json yok).`)
  const dir = self.dir
  const siblings = all.filter((m) => m.id !== id).map((m) => readSibling(m.id, m.dir))
  const findings: Record<CheckResult['id'], Finding[]> = {
    manifest: [],
    entry: [],
    tables: [],
    names: [],
    imports: [],
    access: [],
    company: [],
  }
  const add = (check: CheckResult['id'], severity: Severity, message: string, file?: string) =>
    findings[check].push({ severity, message, ...(file ? { file } : {}) })

  // 1. manifest
  let manifest: Manifest = {}
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'module.json'), 'utf8')) as Manifest
  } catch (error) {
    add('manifest', 'error', `module.json okunamadı: ${(error as Error).message}`, 'module.json')
  }
  const result = validateManifest(manifest, {
    folderName: basename(dir),
    moduleDir: dir,
    coreVersion: CORE_VERSION,
    sdkVersion: SDK_VERSION,
  })
  if (!result.ok) for (const i of result.issues) add('manifest', 'error', `${i.path}: ${i.message}`, 'module.json')
  const moduleId = typeof manifest.id === 'string' ? manifest.id : id
  const prefix = `${moduleId}_`
  const declaredTables = new Map((manifest.data?.tables ?? []).map((t) => [t.name, t.scope]))

  const sources: SourceFile[] = walk(dir, ['.ts']).map((abs) => ({
    rel: toRel(dir, abs),
    abs,
    text: readFileSync(abs, 'utf8'),
  }))
  const appSources = sources.filter((f) => !f.rel.startsWith('tests/'))

  // 2. entry
  const entryRel = typeof manifest.entry === 'string' ? manifest.entry.replace(/^\.\//, '') : 'index.ts'
  const entry = sources.find((f) => f.rel === entryRel)
  if (!entry) add('entry', 'error', `entry dosyası bulunamadı: ${entryRel}`)
  else if (!/export\s+default\s+defineModule\s*\(/.test(stripComments(entry.text)))
    add('entry', 'error', 'varsayılan export bir defineModule({...}) çağrısı olmalı', entry.rel)
  else if (!/from\s+['"]@atlas\/sdk['"]/.test(entry.text))
    add('entry', 'error', "defineModule '@atlas/sdk' paketinden gelmeli", entry.rel)

  // 3. tables ve 7. company: migration'lar
  const migrationDir = join(dir, 'infrastructure', 'migrations')
  const created = new Map<string, SqlTable>()
  const indexes: Array<{ table: string; columns: string[] }> = []
  const touched = new Map<string, string>()
  for (const abs of walk(migrationDir, ['.sql', '.ts'])) {
    const rel = toRel(dir, abs)
    const raw = readFileSync(abs, 'utf8')
    if (abs.endsWith('.sql')) {
      const sql = stripSqlComments(raw)
      for (const t of sqlTableRefs(sql)) if (!touched.has(t)) touched.set(t, rel)
      for (const t of sqlCreatedTables(sql, rel)) created.set(t.name, t)
      // SQLite CHECK değiştiremez: tablo geçici adla yeniden kurulup eski adını alır. Geçici ad bildirilmez.
      for (const [, from, to] of sql.matchAll(/\bALTER\s+TABLE\s+["`]?(\w+)["`]?\s+RENAME\s+TO\s+["`]?(\w+)["`]?/gi)) {
        const t = created.get(from!)
        if (!t || !declaredTables.has(to!) || declaredTables.has(from!) || !from!.startsWith(prefix)) continue
        created.delete(from!)
        created.set(to!, { ...t, name: to! })
        touched.delete(from!)
      }
      indexes.push(...sqlIndexes(sql))
    } else {
      const code = stripComments(raw)
      for (const m of code.matchAll(
        /\.(createTable|alterTable|dropTable|dropTableIfExists|renameTable|table|hasTable)\s*\(\s*(['"`])([^'"`]+)\2/g
      )) {
        if (!touched.has(m[3]!)) touched.set(m[3]!, rel)
        if (m[1] === 'createTable') {
          const body = code.slice(m.index, code.indexOf('})', m.index) + 2)
          created.set(m[3]!, { name: m[3]!, file: rel, body })
          if (/\.index\(\s*\[\s*['"]company_id['"]/.test(body) || /\.unique\(\s*\[\s*['"]company_id['"]/.test(body))
            indexes.push({ table: m[3]!, columns: ['company_id'] })
        }
      }
      for (const m of code.matchAll(/\b(?:raw|exec)\s*\(\s*(['"`])([\s\S]*?)\1/g))
        for (const t of sqlTableRefs(m[2]!)) if (!touched.has(t)) touched.set(t, rel)
    }
  }
  for (const [table, file] of touched) {
    if (!table.startsWith(prefix))
      add('tables', 'error', `başka modülün ya da Core'un tablosuna dokunuyor: ${table}`, file)
    else if (!declaredTables.has(table)) add('tables', 'error', `manifestte bildirilmemiş tablo: ${table}`, file)
  }
  for (const table of declaredTables.keys())
    if (!created.has(table)) add('tables', 'warning', `manifestteki tabloyu oluşturan migration bulunamadı: ${table}`)

  for (const [table, scope] of declaredTables) {
    if (scope !== 'company') continue
    const t = created.get(table)
    if (!t) continue
    const isTs = t.file.endsWith('.ts')
    const notNull = isTs
      ? /['"]company_id['"]\)[^\n]*\.notNullable\(\)/.test(t.body)
      : /(^|,)\s*["`]?company_id["`]?\s+\w+[^,]*\bNOT\s+NULL\b/i.test(t.body)
    if (!notNull) add('company', 'error', `${table}: company_id NOT NULL kolonu yok`, t.file)
    const inlineKey = /\b(?:PRIMARY\s+KEY|UNIQUE)\s*\(\s*["`]?company_id\b/i.test(t.body)
    const indexed = inlineKey || indexes.some((i) => i.table === table && i.columns[0] === 'company_id')
    if (!indexed) add('company', 'error', `${table}: company_id ile başlayan indeks yok`, t.file)
  }

  // 4. names
  const permissions = new Set(manifest.permissions ?? [])
  const defined = new Map<string, string>()
  for (const f of appSources) {
    const code = stripComments(f.text)
    for (const m of code.matchAll(/\bpermissions\.define\s*\(\s*(['"])([^'"]+)\1/g)) defined.set(m[2]!, f.rel)
  }
  for (const [p, file] of defined) {
    if (!p.startsWith(`${moduleId}.`)) add('names', 'error', `izin modül ad alanında değil: ${p}`, file)
    else if (!permissions.has(p)) add('names', 'error', `kodda tanımlı izin manifestte yok: ${p}`, file)
  }
  if (defined.size > 0)
    for (const p of permissions)
      if (!defined.has(p)) add('names', 'warning', `manifestteki izin kodda tanımlanmamış (etiketsiz kalır): ${p}`)
  const names = messageNames(sources)
  const seen = new Map<string, string>()
  for (const n of names) {
    const where = `${n.file}:${n.line}`
    if (!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9-]*\.v[1-9][0-9]*$/.test(n.name))
      add('names', 'error', `komut/sorgu adı <modül>.<ad>.v<n> biçiminde değil: ${n.name}`, where)
    else if (!n.name.startsWith(`${moduleId}.`))
      add('names', 'error', `komut/sorgu adı modül ad alanında değil: ${n.name}`, where)
    if (seen.has(n.name)) add('names', 'error', `aynı ad iki kez tanımlı: ${n.name} (${seen.get(n.name)})`, where)
    else seen.set(n.name, where)
    const clash = siblings.find((s) => s.names.has(n.name))
    if (clash) add('names', 'error', `"${clash.id}" modülüyle çakışan ad: ${n.name}`, where)
  }

  // 5. imports
  const declaredDeps = { ...manifest.dependencies?.required, ...manifest.dependencies?.optional }
  const byPackage = new Map(siblings.filter((s) => s.packageName).map((s) => [s.packageName!, s]))
  const own: { name?: string; dependencies?: Record<string, string> } = existsSync(join(dir, 'package.json'))
    ? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    : {}
  for (const f of appSources) {
    const code = stripComments(f.text)
    const specs = [
      ...code.matchAll(/\b(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?(['"])([^'"]+)\1/g),
      ...code.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g),
    ]
    for (const m of specs) {
      const spec = m[2]!
      const where = `${f.rel}:${lineOf(code, m.index)}`
      if (spec.startsWith('.')) {
        const target = resolve(dirname(f.abs), spec)
        const rel = relative(dir, target)
        if (!rel.startsWith('..')) continue
        const other = siblings.find((s) => !relative(s.dir, target).startsWith('..'))
        if (!other) add('imports', 'error', `modül klasörünün dışına göreli import: ${spec}`, where)
        else
          add(
            'imports',
            'error',
            `"${other.id}" modülüne göreli yolla erişiliyor; @atlas/addon-${other.id}/contracts kullanın`,
            where
          )
        continue
      }
      if (BUILTINS.has(spec)) continue
      const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!
      if (ALLOWED_PACKAGES.has(pkg) || pkg === own.name) continue
      const other = byPackage.get(pkg)
      if (other) {
        const sub = spec.slice(pkg.length)
        if (sub !== '/contracts' && !sub.startsWith('/contracts/'))
          add('imports', 'error', `"${other.id}" modülünden yalnızca contracts import edilebilir: ${spec}`, where)
        else if (!(other.id in declaredDeps))
          add('imports', 'error', `"${other.id}" modülü import ediliyor ama module.json bağımlılıklarında yok`, where)
        else if (!f.rel.startsWith('infrastructure/adapters/'))
          add('imports', 'error', `"${other.id}" sözleşmeleri yalnızca infrastructure/adapters/ içinden import edilir`, where)
        continue
      }
      if (pkg.startsWith('@atlas/'))
        add('imports', 'error', `modüller ${pkg} paketini import edemez (yalnızca sdk ve kernel)`, where)
      else if (!(pkg in (own.dependencies ?? {})))
        add(
          'imports',
          'warning',
          `üçüncü taraf paket modülün package.json bağımlılıklarında yok: ${pkg}`,
          where
        )
    }
  }

  // 6. access
  for (const f of appSources) {
    if (!f.rel.startsWith('application/')) continue
    const code = blankStrings(stripComments(f.text))
    for (const m of code.matchAll(/^[ \t]*(command|query)\s*:\s*[A-Za-z_$][\w$.]*\s*,?[ \t]*$/gm)) {
      // Bu özelliği taşıyan nesne literalinin sınırları
      let depth = 0
      let open = -1
      for (let i = m.index; i >= 0; i--) {
        const ch = code[i]
        if (ch === '}') depth++
        else if (ch === '{') {
          if (depth === 0) {
            open = i
            break
          }
          depth--
        }
      }
      if (open < 0) continue
      depth = 0
      let close = code.length
      for (let i = open; i < code.length; i++) {
        if (code[i] === '{') depth++
        else if (code[i] === '}' && --depth === 0) {
          close = i
          break
        }
      }
      // Yalnızca nesnenin kendi (birinci düzey) özelliklerine bak
      let top = ''
      depth = 0
      for (let i = open + 1; i < close; i++) {
        const ch = code[i]!
        if (ch === '{' || ch === '(' || ch === '[') depth++
        else if (ch === '}' || ch === ')' || ch === ']') depth--
        else if (depth === 0) top += ch
      }
      if (!/(^|[\s,])access\s*:/.test(top) && !/(^|[\s,])access\s*[,\n]/.test(top))
        add(
          'access',
          'error',
          `${m[1]} işleyicisi access bildirmiyor ({ permission } ya da { public: true })`,
          `${f.rel}:${lineOf(code, m.index)}`
        )
    }
  }

  const checks = (Object.keys(CHECK_TITLES) as Array<CheckResult['id']>).map((cid) => ({
    id: cid,
    title: CHECK_TITLES[cid],
    findings: findings[cid],
  }))
  const count = (s: Severity) => checks.reduce((n, c) => n + c.findings.filter((f) => f.severity === s).length, 0)
  return { module: moduleId, dir, checks, errors: count('error'), warnings: count('warning') }
}
