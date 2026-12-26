/**
 * Modülün builder tanımlarının özeti: hangi kayıt türleri var, adımları ne, hangi kayda bağlılar. Oluşturucunun
 * liste sayfaları ile ilişki haritası buradan okur; uygulama başlatılmaz, dosya yazılmaz.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readDefinition } from './definition.ts'

export interface EntityLink {
  /** Aynı modülde kayıt adı, başka modülde modül.kayıt */
  readonly target: string
  readonly label: string
  readonly required: boolean
}

export interface EntitySummary {
  readonly module: string
  readonly name: string
  readonly label: string
  readonly pluralLabel: string
  readonly icon?: string
  readonly fields: number
  readonly links: readonly EntityLink[]
  readonly states: ReadonlyArray<{ readonly id: string; readonly label: string; readonly tone?: string }>
  readonly steps: ReadonlyArray<{ readonly id: string; readonly label: string; readonly from: readonly string[]; readonly to: string; readonly approval: boolean }>
  /** Doluysa tanım dosyası okunamadı */
  readonly problem?: string
}

export interface ModuleSummary {
  readonly id: string
  readonly entities: readonly EntitySummary[]
  /** Tasarlanmış sayfalar */
  readonly pages: ReadonlyArray<{ readonly id: string; readonly title: string }>
  readonly settings: boolean
}

const jsonFiles = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith('.json')).sort() : [])

function summarize(module: string, file: string): EntitySummary {
  const name = file.split(/[\\/]/).at(-1)!.replace(/\.json$/, '')
  try {
    const d = readDefinition(readFileSync(file, 'utf8'))
    const label = d.label ?? d.name
    return {
      module,
      name: d.name,
      label,
      pluralLabel: d.pluralLabel ?? label,
      ...(d.icon ? { icon: d.icon } : {}),
      fields: d.fields.length,
      links: [...d.fields, ...(d.lines?.fields ?? [])].flatMap((f) =>
        f.type === 'relation' && f.target ? [{ target: f.target, label: f.label ?? f.name, required: !!f.required }] : []
      ),
      states: (d.states ?? []).map((s) => ({ id: s.id, label: s.label ?? s.id, ...(s.tone ? { tone: s.tone } : {}) })),
      steps: (d.transitions ?? []).map((t) => ({ id: t.id, label: t.label ?? t.id, from: t.from, to: t.to, approval: !!t.approval })),
    }
  } catch (error) {
    // Elle bozulmuş tek dosya bütün listeyi kapatmaz; sorunu listede görünür.
    return { module, name, label: name, pluralLabel: name, fields: 0, links: [], states: [], steps: [], problem: (error as Error).message }
  }
}

export function describeModule(addonsDir: string, id: string): ModuleSummary {
  const dir = join(addonsDir, id, 'builder')
  return {
    id,
    entities: jsonFiles(dir).filter((x) => !x.startsWith('_')).map((x) => summarize(id, join(dir, x))),
    pages: jsonFiles(join(dir, 'pages')).map((x) => {
      const page = x.replace(/\.json$/, '')
      try {
        const { title } = JSON.parse(readFileSync(join(dir, 'pages', x), 'utf8')) as { title?: unknown }
        return { id: page, title: typeof title === 'string' && title ? title : page }
      } catch {
        return { id: page, title: page }
      }
    }),
    settings: existsSync(join(dir, '_settings.json')),
  }
}

/** Bütün modüllerin özeti */
export const moduleMap = (addonsDir: string): ModuleSummary[] =>
  readdirSync(addonsDir).filter((id) => existsSync(join(addonsDir, id, 'module.json'))).sort().map((id) => describeModule(addonsDir, id))
