#!/usr/bin/env node
/**
 * Manifest–import uyumu (PDF 5.7, 10.3 "Architecture rules"): bir modül başka
 * bir modülün dosyasını (yalnızca contracts/ izinli, bkz. rules.cjs) import
 * ediyorsa o modülü module.json'da required veya optional bağımlılık olarak
 * bildirmiş olmalıdır. Bildirilmemiş bağımlılık, resolver'ın sıralamasını ve
 * modül kaldırma korumasını atlatır.
 *
 * Kullanım: node tools/dependency-cruiser/manifest-imports.mjs [kök=.]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const depcruiseBin = join(here, '..', '..', 'node_modules', 'dependency-cruiser', 'bin', 'dependency-cruiser.mjs')

export function manifestImportViolations(root) {
  if (!existsSync(join(root, 'addons'))) return []
  const result = spawnSync(
    process.execPath,
    [depcruiseBin, '--config', join(here, 'rules.cjs'), '--output-type', 'json', 'addons'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  if (!result.stdout) throw new Error(`dependency-cruiser çıktı üretmedi: ${result.stderr}`)
  const modules = JSON.parse(result.stdout).modules
  const manifests = new Map()
  const manifestOf = (id) => {
    if (!manifests.has(id)) {
      const file = join(root, 'addons', id, 'module.json')
      manifests.set(id, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null)
    }
    return manifests.get(id)
  }
  const violations = []
  for (const mod of modules) {
    const from = /^addons\/([^/]+)\//.exec(mod.source)?.[1]
    if (!from) continue
    for (const dep of mod.dependencies) {
      const to = /^addons\/([^/]+)\//.exec(dep.resolved)?.[1]
      if (!to || to === from) continue
      const manifest = manifestOf(from)
      if (!manifest) {
        violations.push({ from: mod.source, to: dep.resolved, message: `addons/${from}/module.json bulunamadı` })
        continue
      }
      const declared = { ...manifest.dependencies?.required, ...manifest.dependencies?.optional }
      if (!(to in declared)) {
        violations.push({
          from: mod.source,
          to: dep.resolved,
          message: `"${from}" modülü "${to}" modülünü import ediyor ama module.json bağımlılıklarında bildirmemiş`,
        })
      }
    }
  }
  return violations
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? '.')
  const violations = manifestImportViolations(root)
  for (const v of violations) console.error(`  error manifest-import: ${v.from} → ${v.to}\n    ${v.message}`)
  if (violations.length > 0) {
    console.error(`\nx ${violations.length} manifest–import uyumsuzluğu.`)
    process.exit(1)
  }
  console.log('✔ manifest–import uyumu: ihlal yok')
}
