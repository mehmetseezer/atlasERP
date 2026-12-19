/**
 * Dosya değişiklik planı: önce bütün adımlar denetlenir (var olan dosyanın üzerine yazılmaz,
 * işaretçi bulunmalı), sonra hepsi birlikte yazılır. Yarım kalan üretim olmaz.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative } from 'node:path'

export class PlanError extends Error {}

type Step =
  { kind: 'create'; path: string; content: string } | { kind: 'edit'; path: string; apply: (text: string) => string }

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

  /** Denetler ve yazar; yazılan dosyaları kökten göreli döner. */
  apply(options: { dryRun?: boolean } = {}): Array<{ action: 'create' | 'edit'; path: string }> {
    const results: Array<{ action: 'create' | 'edit'; path: string; content: string }> = []
    const pending = new Map<string, string>()
    const read = (path: string) => pending.get(path) ?? readFileSync(path, 'utf8')
    for (const step of this.#steps) {
      if (step.kind === 'create') {
        if (existsSync(step.path) || pending.has(step.path))
          throw new PlanError(`${this.#rel(step.path)} zaten var; üzerine yazılmaz.`)
        pending.set(step.path, step.content)
        results.push({ action: 'create', path: step.path, content: step.content })
      } else {
        if (!existsSync(step.path) && !pending.has(step.path))
          throw new PlanError(`${this.#rel(step.path)} bulunamadı.`)
        let next: string
        try {
          next = step.apply(read(step.path))
        } catch (error) {
          if (error instanceof PlanError) throw new PlanError(`${this.#rel(step.path)}: ${error.message}`)
          throw error
        }
        pending.set(step.path, next)
        const created = results.find((r) => r.path === step.path)
        if (created) created.content = next
        else results.push({ action: 'edit', path: step.path, content: next })
      }
    }
    if (!options.dryRun)
      for (const r of results) {
        mkdirSync(dirname(r.path), { recursive: true })
        writeFileSync(r.path, r.content)
      }
    return results.map((r) => ({ action: r.action, path: this.#rel(r.path) }))
  }

  #rel(path: string) {
    return relative(this.root, path).replace(/\\/g, '/')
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
