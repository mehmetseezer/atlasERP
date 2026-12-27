// i18n:off — geliştirici iletisi
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

export interface DiscoveredModule {
  readonly folderName: string
  readonly dir: string
  readonly manifestPath: string
  /** Ayrıştırılmış module.json; okunamadıysa undefined ve `error` dolu. */
  readonly raw: unknown
  readonly error?: string
}

/**
 * Discovery (PDF 3.3 adım 4): kök klasörlerdeki (varsayılan addons/) her alt
 * klasörde module.json aranır. Kod çalıştırılmaz; yalnızca statik manifest
 * okunur. Sonuç klasör adına göre sıralıdır (deterministik).
 */
export function discoverModules(roots: readonly string[]): DiscoveredModule[] {
  const found = new Map<string, DiscoveredModule>()
  const duplicates: DiscoveredModule[] = []
  for (const root of roots.map((r) => resolve(r))) {
    if (!existsSync(root)) continue
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const dir = join(root, entry.name)
      const manifestPath = join(dir, 'module.json')
      if (!existsSync(manifestPath)) continue
      let module: DiscoveredModule
      try {
        module = { folderName: basename(dir), dir, manifestPath, raw: JSON.parse(readFileSync(manifestPath, 'utf8')) }
      } catch (error) {
        module = {
          folderName: basename(dir),
          dir,
          manifestPath,
          raw: undefined,
          error: `module.json okunamadı: ${(error as Error).message}`,
        }
      }
      if (found.has(module.folderName)) {
        duplicates.push({ ...module, raw: undefined, error: `"${module.folderName}" birden fazla kökte bulundu` })
      } else found.set(module.folderName, module)
    }
  }
  for (const dup of duplicates) found.set(dup.folderName, dup)
  return [...found.values()].sort((a, b) => a.folderName.localeCompare(b.folderName))
}
