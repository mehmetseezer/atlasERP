#!/usr/bin/env node
/**
 * arch:verify — mimari kuralların gerçekten kırmızı/yeşil verdiğini kanıtlar
 * (Aşama 1 çıkış ölçütü, Bölüm 12.1).
 *
 *  - fixtures/clean      : kurallara uyan örnek ağaç → sıfır ihlal beklenir.
 *  - fixtures/violations : her kuralı en az bir kez çiğneyen ağaç → rules.cjs'teki
 *                          her kuralın en az bir ihlal üretmesi beklenir.
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { manifestImportViolations } from './manifest-imports.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const configPath = join(here, 'rules.cjs')
const config = require(configPath)
// Kök devDependency; paket bin dosyasını 'exports' ile açmadığı için yol ile bulunur.
const depcruiseBin = join(here, '..', '..', 'node_modules', 'dependency-cruiser', 'bin', 'dependency-cruiser.mjs')

function cruise(fixture) {
  const cwd = join(here, 'fixtures', fixture)
  const roots = ['apps', 'core', 'packages', 'addons']
  const result = spawnSync(
    process.execPath,
    [depcruiseBin, '--config', configPath, '--output-type', 'json', ...roots],
    { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  if (!result.stdout) {
    console.error(result.stderr)
    throw new Error(`dependency-cruiser '${fixture}' için çıktı üretmedi`)
  }
  return JSON.parse(result.stdout).summary.violations
}

let failed = false

const clean = cruise('clean')
if (clean.length === 0) {
  console.log('✔ clean: ihlal yok')
} else {
  failed = true
  console.error(`✖ clean: ${clean.length} beklenmeyen ihlal`)
  for (const v of clean) console.error(`   ${v.rule.name}: ${v.from} → ${v.to}`)
}

const violations = cruise('violations')
const fired = new Set(violations.map((v) => v.rule.name))
for (const rule of config.forbidden) {
  if (fired.has(rule.name)) {
    console.log(`✔ violations: ${rule.name}`)
  } else {
    failed = true
    console.error(`✖ violations: '${rule.name}' kuralı tetiklenmedi`)
  }
}

// Manifest–import uyumu (PDF 5.7): dependency-cruiser dışında, aynı fixture'larla
const cleanManifest = manifestImportViolations(join(here, 'fixtures', 'clean'))
if (cleanManifest.length === 0) console.log('✔ clean: manifest–import uyumlu')
else {
  failed = true
  for (const v of cleanManifest) console.error(`✖ clean: ${v.message}`)
}
if (manifestImportViolations(join(here, 'fixtures', 'violations')).length > 0) console.log('✔ violations: manifest-import')
else {
  failed = true
  console.error("✖ violations: 'manifest-import' kuralı tetiklenmedi")
}

if (failed) {
  console.error('\nMimari kural doğrulaması BAŞARISIZ.')
  process.exit(1)
}
console.log('\nTüm mimari kurallar beklendiği gibi kırmızı/yeşil veriyor.')
