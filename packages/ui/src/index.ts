/**
 * @atlas/ui — Edge partial kayıt defteri (Bölüm 14.4).
 *
 * Typed access to packages/ui/registry.json. The Edge partials live in ../views,
 * the browser entry in ../js/index.js and the host-side Edge wiring in ../server.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** lines: çok satırlı metin; links: "Metin | /adres" satırları; path: bu sunucudaki adres */
export type PropType = 'lines' | 'links' | 'path' | 'string' | 'boolean' | 'number' | 'enum' | 'icon' | 'url' | 'array' | 'object'

export interface PropSchema {
  type: PropType
  values?: Array<string | number>
  default?: unknown
  description?: string
  items?: Record<string, string>
  shape?: Record<string, string>
}

export interface RegistryEntry {
  partial: string
  file: string
  label: string
  icon: string
  category: string
  fluent?: string
  aliases?: string[]
  builder: boolean
  /** Sayfa tasarımında kullanılır: düzenlenebilen prop'lar; boş liste veriye bağlı bloktur (kutucuk, tablo, grafik) */
  page?: string[]
  slots: string[]
  props: Record<string, PropSchema>
  js?: string[]
  requiresContext?: string[]
  note?: string
}

export interface ComponentRegistry {
  version: number
  description: string
  namespace: string
  viewsRoot: string
  assets: { css: string; js: string }
  categories: Record<string, string>
  components: Record<string, RegistryEntry>
}

export const registryPath = fileURLToPath(new URL('../registry.json', import.meta.url))
export const viewsPath = fileURLToPath(new URL('../views', import.meta.url))

export function loadRegistry(): ComponentRegistry {
  return JSON.parse(readFileSync(registryPath, 'utf8')) as ComponentRegistry
}

/** Resolves a block type or one of its aliases (e.g. `kpi-card` → `stat-card`). */
export function resolveBlock(registry: ComponentRegistry, type: string): RegistryEntry | undefined {
  return (
    registry.components[type] ??
    Object.values(registry.components).find((entry) => entry.aliases?.includes(type))
  )
}
