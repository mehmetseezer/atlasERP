/**
 * Dosya değişiklik planı: önce bütün adımlar denetlenir (var olan dosyanın üzerine yazılmaz,
 * işaretçi bulunmalı), sonra hepsi birlikte yazılır. Yarım kalan üretim olmaz.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { PlanError } from './errors.ts'
import { plannedCatalogs, type Overlay } from './i18n/module_catalog.ts'
import { markSource } from './i18n/mark.ts'
import { merge3, type Merged } from './merge.ts'

export { PlanError }

type Step =
  | { kind: 'create'; path: string; content: string }
  | { kind: 'edit'; path: string; apply: (text: string) => string }
  | { kind: 'merge'; path: string; base: string; next: string }
  | { kind: 'remove'; path: string; base: string }

export type PlanAction = 'create' | 'edit' | 'delete'

export interface PlannedFile {
  readonly action: PlanAction
  /** Kökten göreli */
  readonly path: string
  /** Yeni dosyada boş */
  readonly before: string
  readonly after: string
  /** Elle değiştirilmiş satırla çakışan yerler (Plan.merge) */
  readonly conflicts: Merged['conflicts']
}

export class Plan {
  readonly #steps: Step[] = []
  readonly root: string
  constructor(root: string) {
    this.root = root
  }

  create(path: string, content: string): this {
    this.#steps.push({ kind: 'create', path, content })
    return this
  }

  edit(path: string, apply: (text: string) => string): this {
    this.#steps.push({ kind: 'edit', path, apply })
    return this
  }

  /** Üretilmiş dosyayı yeni üretime taşır; elle eklenen satırlar kalır (merge.ts). */
  merge(path: string, base: string, next: string): this {
    if (base !== next) this.#steps.push({ kind: 'merge', path, base, next })
    return this
  }

  /** Artık üretilmeyen dosyayı siler; elle değiştirilmişse silmez, hata verir. */
  remove(path: string, base: string): this {
    this.#steps.push({ kind: 'remove', path, base })
    return this
  }

  /**
   * Bütün adımları denetler ve değişecek dosyaları içeriğiyle döner; yazmaz. Üretilen kodun metinleri çeviriye bağlanır
   * ve modülün katalogları koda göre güncellenir (ADR-0064); şablonlar düz metin yazar.
   */
  preview(): PlannedFile[] {
    const files = new Map<string, { action: PlanAction; before: string; after: string }>()
    const conflicts = new Map<string, Merged['conflicts']>()
    for (const step of this.#steps) {
      const known = files.get(step.path)
      if (step.kind === 'create') {
        if (known || existsSync(step.path))
          throw new PlanError(`${this.#rel(step.path)} zaten var; üzerine yazılmaz.`)
        files.set(step.path, { action: 'create', before: '', after: marked(step.path, step.content) })
        continue
      }
      if (step.kind === 'remove' && !existsSync(step.path)) continue
      if (!known && !existsSync(step.path)) throw new PlanError(`${this.#rel(step.path)} bulunamadı.`)
      const before = known?.before ?? readFileSync(step.path, 'utf8')
      const current = known?.after ?? before
      if (step.kind === 'remove') {
        const text = before.replace(/\r\n/g, '\n')
        if (text !== step.base && text !== marked(step.path, step.base))
          throw new PlanError(`${this.#rel(step.path)} elle değiştirilmiş; silinmedi. Önce elle eklenen kısmı taşıyın ve dosyayı silin.`)
        files.set(step.path, { action: 'delete', before, after: '' })
        continue
      }
      let after: string
      try {
        if (step.kind === 'edit') {
          after = step.apply(current)
          // Elle yazılmış ve işaretlenmemiş dosyaya yalnızca istenen satır eklenir.
          if (marked(step.path, current) === current) after = marked(step.path, after)
        }
        else {
          const merged = merge3(marked(step.path, step.base), marked(step.path, current), marked(step.path, step.next))
          after = merged.text
          if (merged.conflicts.length) conflicts.set(step.path, merged.conflicts)
        }
      } catch (error) {
        if (error instanceof PlanError) throw new PlanError(`${this.#rel(step.path)}: ${error.message}`)
        throw error
      }
      files.set(step.path, { action: known?.action ?? 'edit', before, after })
    }
    this.#catalogs(files)
    return [...files]
      .filter(([, f]) => f.action === 'create' || f.before !== f.after)
      .map(([path, f]) => ({ ...f, path: this.#rel(path), conflicts: conflicts.get(path) ?? [] }))
  }

  /**
   * Denetler ve yazar; yazılan dosyaları kökten göreli döner. Çakışma varsa yazmaz; `allowConflicts`
   * çakışan yerlere git biçiminde işaret koyar (dosya elle düzeltilene kadar derlenmez).
   */
  apply(
    options: { dryRun?: boolean; allowConflicts?: boolean } = {}
  ): Array<{ action: PlanAction; path: string }> {
    const files = this.preview()
    if (!options.dryRun) assertNoConflicts(files, options.allowConflicts)
    if (!options.dryRun) writeFiles(this.root, files)
    return files.map(({ action, path }) => ({ action, path }))
  }

  /** Değişen her modülün katalog dosyalarını plana ekler. */
  #catalogs(files: Map<string, { action: PlanAction; before: string; after: string }>): void {
    const overlay: Overlay = new Map([...files].map(([path, f]) => [path, f.action === 'delete' ? undefined : f.after]))
    const modules = new Set([...files.keys()].flatMap((path) => moduleOf(path, this.root, overlay) ?? []))
    for (const dir of modules)
      for (const [path, after] of plannedCatalogs(dir, overlay)) {
        const planned = files.get(path)
        const before = planned?.before ?? (existsSync(path) ? readFileSync(path, 'utf8') : '')
        files.set(path, { action: planned?.action ?? (existsSync(path) ? 'edit' : 'create'), before, after })
      }
  }

  #rel(path: string) {
    return relative(this.root, path).replace(/\\/g, '/')
  }
}

/** Test ve migration metni ekranda görünmez. */
const marked = (path: string, content: string): string => (path.endsWith('.ts') && !/[\\/](tests|migrations)[\\/]/.test(path) ? markSource(content, { path }).text : content)

/** Dosyanın modül klasörü; module.json diskte ya da planda durur. */
function moduleOf(path: string, root: string, overlay: Overlay): string | undefined {
  for (let dir = dirname(path); dir.length > root.length && dir.startsWith(root + sep); dir = dirname(dir)) {
    const manifest = join(dir, 'module.json')
    if (overlay.get(manifest) !== undefined || existsSync(manifest)) return dir
  }
  return undefined
}

/** Elle değiştirilmiş satırla çakışan dosya varsa yazdırmaz. */
export function assertNoConflicts(files: readonly PlannedFile[], allowed = false): void {
  const clashing = files.filter((f) => f.conflicts.length)
  if (!clashing.length || allowed) return
  throw new PlanError(`elle değiştirilmiş satırlarla çakışıyor: ${clashing.map((f) => `${f.path} (${f.conflicts.length})`).join(', ')}`)
}

/**
 * Hazır planı yazar. Plan başka iş parçacığında kurulmuş olabilir: önce bütün dosyaların hâlâ planın okuduğu gibi
 * durduğuna bakılır, biri değişmişse hiçbiri yazılmaz.
 */
export function writeFiles(root: string, files: readonly PlannedFile[]): void {
  for (const f of files) {
    const path = join(root, f.path)
    const same = f.action === 'create' ? !existsSync(path) : existsSync(path) && readFileSync(path, 'utf8') === f.before
    if (!same) throw new PlanError(`${f.path} bu sırada değişti; yeniden önizleyin.`)
  }
  for (const f of files) {
    const path = join(root, f.path)
    if (f.action === 'delete') {
      rmSync(path)
      continue
    }
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, f.after)
  }
}

/**
 * `// atlas:<ad>` işaretçisinin önüne, aynı girintiyle satır ekler. İşaretçiler üretilen
 * dosyalarda durur; elle silinirse make:entity hangi dosyayı düzenleyemediğini söyler.
 */
export function insertAt(marker: string, lines: string | readonly string[]) {
  return (text: string): string => {
    const re = new RegExp(`^([ \\t]*)(?://|\\{\\{--) atlas:${marker}\\b.*$`, 'm')
    const m = re.exec(text)
    if (!m) throw new PlanError(`"atlas:${marker}" işaretçisi bulunamadı`)
    const indent = m[1] ?? ''
    const block = (typeof lines === 'string' ? [lines] : lines).map((l) => (l ? indent + l : l)).join('\n')
    return text.slice(0, m.index) + block + '\n' + text.slice(m.index)
  }
}
